import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createAppServer } from '../server/index.js';

test('database failures are sanitized and later requests can recover', async t => {
  const pool = new EventEmitter();
  const secretError = Object.assign(new Error('postgres://secret'), { code: 'ECONNRESET' });
  let queries = 0;
  pool.query = async () => {
    queries++;
    // Fail initial table setup, then the first SELECT and the first INSERT.
    if ([1, 4, 6].includes(queries)) throw secretError;
    return { rows: [] };
  };
  pool.end = t.mock.fn(async () => {});
  const logger = t.mock.method(console, 'error', () => {});
  const server = createAppServer({ pool });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    if (server.listening) return new Promise(resolve => server.close(resolve));
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const url = base + '/api/leaderboard';

  assert.doesNotThrow(() => pool.emit('error', secretError));
  for (const count of [1, 4]) {
    const response = await fetch(url);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Ошибка сервера.' });
    assert.equal(queries, count);
  }
  assert.deepEqual(await (await fetch(url)).json(), []);
  assert.equal(queries, 5);
  const post = () => fetch(base + '/api/results', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'a'.repeat(32), anonymous: true, score: 100, health: 80 })
  });
  assert.equal((await post()).status, 500);
  assert.equal(queries, 6);
  assert.deepEqual(await (await post()).json(), { saved: true });
  assert.equal(queries, 7);
  assert.equal(logger.mock.callCount(), 4);
  assert.ok(logger.mock.calls.every(({ arguments: args }) => args[1] === 'ECONNRESET'));
  await new Promise(resolve => server.close(resolve));
  assert.equal(pool.end.mock.callCount(), 1);
});
