import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createAppServer } from '../server/index.js';
import { API_LIMITS, clientAddress, createRateLimiter } from '../server/rate-limit.js';

test('direct connections ignore forwarding headers and malformed addresses fall back to the peer', () => {
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '192.0.2.1, 2001:db8::1' } };
  assert.equal(clientAddress(req, false), '127.0.0.1');
  assert.equal(clientAddress(req, true), '2001:db8::1');
  req.headers['x-forwarded-for'] = '192.0.2.1, invalid';
  assert.equal(clientAddress(req, true), '127.0.0.1');
});

test('API limits are independent, ignore preflight and use the trusted forwarding hop', async t => {
  let time = 0;
  const limits = Object.fromEntries(Object.keys(API_LIMITS).map(route => [route, { max: 1, windowMs: 1000 }]));
  const server = createAppServer({ legacyApi: true,
    catalog: async () => [],
    rateLimit: { limits, now: () => time, trustRenderProxy: true }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (path, method, forwarded = '192.0.2.1') => fetch(base + path, {
    method, headers: { 'X-Forwarded-For': forwarded, Origin: 'https://alwaaa.github.io' }
  });
  assert.equal((await request('/api/results', 'OPTIONS')).status, 204);
  assert.equal((await request('/api/results', 'POST')).status, 400);
  const limited = await request('/api/results', 'POST', '198.51.100.1, 192.0.2.1');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '1');
  assert.equal(limited.headers.get('Access-Control-Expose-Headers'), 'Retry-After');
  assert.equal((await request('/api/results', 'POST', '192.0.2.2')).status, 400);
  assert.equal((await request('/api/movies', 'GET')).status, 503);
  assert.equal((await request('/api/movies', 'GET')).status, 429);
  assert.equal((await request('/api/leaderboard?page=0', 'GET')).status, 400);
  assert.equal((await request('/api/leaderboard?page=1', 'GET')).status, 429);
  time += 1000;
  assert.equal((await request('/api/results', 'POST')).status, 400);
});

test('expired counters free capacity even if the addresses never return', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let time = 0;
  const limiter = createRateLimiter({
    limits: { 'GET /api/movies': { max: 1, windowMs: 1000 } },
    now: () => time, cleanupMs: 1000, maxBuckets: 1, trustRenderProxy: false
  });
  t.after(() => limiter.close());
  const attempt = remoteAddress => limiter.retryAfter({
    method: 'GET', headers: {}, socket: { remoteAddress }
  }, '/api/movies');
  assert.equal(attempt('192.0.2.1'), 0);
  assert.equal(attempt('192.0.2.2'), 1);
  time += 1000;
  t.mock.timers.tick(1000);
  assert.equal(attempt('192.0.2.2'), 0);
});
