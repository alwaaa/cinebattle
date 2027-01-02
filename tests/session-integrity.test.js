import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessions } from '../server/sessions.js';
import { createRateLimiter, API_LIMITS } from '../server/rate-limit.js';
import { createAppServer } from '../server/index.js';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const films = Array.from({ length: 10 }, (_, n) => ({
  title: 'Проба ' + n, year: 2005, kinopoiskId: n + 1, frames: ['still' + n], aliases: ['Still ' + n]
}));
const random = () => 0.99999;
const player = { mode: 'classic', nickname: 'Игрок', anonymous: false };

function fixture(t, options = {}) {
  const rows = new Map();
  const history = [];
  const store = {
    async add(entry) {
      history.push(entry.id);
      if (!rows.has(entry.id)) rows.set(entry.id, { ...entry, createdAt: new Date().toISOString() });
    },
    async list(mode) { return [...rows.values()].filter(r => r.mode === mode); },
    ...options.store
  };
  const sessions = createSessions(options.catalog ?? (async () => films), store,
    { random, seed: 7, now: options.now });
  t.after(() => sessions.close());
  return { rows, history, sessions };
}

async function untilLast(sessions, p = player) {
  let view = await sessions.start(p);
  const { token } = view;
  for (let n = 0; n < 30; n++) {
    if (view.completed === 4 && view.phase === 'active') return { token, version: view.version, action: 'skip' };
    const action = { reward: 'reward', frame: 'ready', active: 'skip', feedback: 'next' }[view.phase];
    view = await sessions.act({ token, version: view.version, action, item: 'golden_ticket' });
  }
  assert.fail('Expected a final question');
}

test('invalid actions and input from a client cannot change game state, player or clock', async t => {
  let now = 0;
  const { sessions, rows } = fixture(t, { now: () => now });
  const { token, version, offer } = await sessions.start(player);
  const reward = { token, version, action: 'reward', item: offer[0] };
  await assert.rejects(sessions.act({ ...reward, token: null }), /SESSION_EXPIRED/);
  for (const action of ['boss', 'answer', 'skip', 'next', 'ready', 'event', 'timeout']) {
    await assert.rejects(sessions.act({ token, version, action }), /WRONG_PHASE/);
  }
  await assert.rejects(sessions.act({ ...reward, item: 'oscar' }), /INVALID_ACTION/);
  const first = await sessions.act(reward);
  const ready = { token, version: first.version, action: 'ready' };
  const open = await sessions.act(ready);
  now = 3000;
  assert.equal((await sessions.act(ready)).remainingMs, open.remainingMs - 3000);
  const answer = { token, version: open.version, action: 'answer' };
  for (const text of ['', '  ', 1, null, {}, [], 'x'.repeat(161), '\ud800']) {
    await assert.rejects(sessions.act({ ...answer, text }), /INVALID_ACTION/);
  }
  const bad = await sessions.act({ ...answer, text: 'Не тот фильм', score: 50000, health: 500,
    outcome: 'correct', elapsed: 0, mode: 'endless', completed: 10, items: ['oscar'] });
  assert.equal(bad.feedback.outcome, 'mistake');
  assert.equal(bad.feedback.elapsed, 3000);
  assert.equal(bad.completed, 1);
  assert.equal(bad.state.score, 0);
  assert.equal(bad.state.health, 80);
  assert.deepEqual(bad.state.inventory.counts, { golden_ticket: 1 });
  await assert.rejects(sessions.act({ ...answer, text: 'Проба 9' }), /STALE_ACTION/);
  assert.equal(rows.size, 0);
});

test('two different simultaneous actions advance one version, identical final moves share a write', async t => {
  const { sessions, rows, history } = fixture(t);
  const final = await untilLast(sessions);
  const replies = await Promise.allSettled([
    ...Array.from({ length: 12 }, () => sessions.act(final)),
    sessions.act({ ...final, action: 'answer', text: 'Проба 5' })
  ]);
  assert.equal(replies.pop().reason.message, 'STALE_ACTION');
  for (const { value } of replies) {
    assert.equal(value.phase, 'finished');
    assert.equal(value.completed, 5);
    assert.deepEqual(value.receipt, { saved: true, place: 1 });
  }
  assert.equal(rows.size, 1);
  assert.equal(history.length, 1);
  assert.equal([...rows.values()][0].score, 0);
  await assert.rejects(sessions.act({ ...final, version: final.version + 1 }), /WRONG_PHASE/);
  await assert.rejects(sessions.retry({ id: '0'.repeat(32) }), /RECEIPT_EXPIRED/);
  assert.equal(history.length, 1);
});

test('parallel sessions keep separate inventories, player identity, mode and result ids', async t => {
  const { sessions, rows, history } = fixture(t);
  const users = Array.from({ length: 24 }, (_, i) => ({
    ...player, nickname: 'Тест ' + i, mode: i % 2 ? 'endless' : 'classic'
  }));
  const finals = await Promise.all(users.map(p => untilLast(sessions, p)));
  assert.equal(new Set(finals.map(x => x.token)).size, users.length);
  await Promise.all(finals.map((input, i) => sessions.act({
    ...input, nickname: 'Изменён', mode: 'invalid', health: 999, score: 999999, id: '0'.repeat(32), completedRounds: i
  })));
  assert.equal(rows.size, users.length);
  assert.equal(history.length, users.length);
  for (const user of users) {
    const row = [...rows.values()].find(x => x.nickname === user.nickname);
    assert.equal(row.mode, user.mode);
    assert.equal(row.score, 0);
    assert.equal(row.completedRounds, 5);
    assert.equal(row.health, 0);
    assert.deepEqual(row.items, Array(3).fill('golden_ticket'));
  }
});

test('an acknowledged insert followed by a failed rank read is idempotent on receipt retry', async t => {
  let reads = 0;
  const { sessions, rows, history } = fixture(t, { store: {
    async list() { if (!reads++) throw Error('temporary'); return [...rows.values()]; }
  } });
  const final = await untilLast(sessions);
  const { receipt } = await sessions.act(final);
  assert.equal(receipt.saved, false);
  assert.equal(rows.size, 1);
  const confirmations = await Promise.all(Array.from({ length: 8 }, () => sessions.retry({ id: receipt.id })));
  for (const confirmation of confirmations) assert.deepEqual(confirmation, { saved: true, place: 1 });
  assert.equal(history.length, 2);
  assert.equal(new Set(history).size, 1);
  assert.equal(rows.size, 1);
});

test('cancelled and idle games cannot submit or create a score, catalog outages recover', async t => {
  let now = 0, calls = 0;
  const { sessions, rows } = fixture(t, {
    now: () => now, catalog: async () => { if (!calls++) throw Error('unavailable'); return films; }
  });
  await assert.rejects(sessions.start(player), /CATALOG_UNAVAILABLE/);
  const cancelled = await untilLast(sessions);
  await sessions.act({ ...cancelled, action: 'cancel' });
  await assert.rejects(sessions.act(cancelled), /SESSION_EXPIRED/);
  const expired = await untilLast(sessions);
  now += 30 * 60000;
  await assert.rejects(sessions.act(expired), /SESSION_EXPIRED/);
  assert.equal(rows.size, 0);
  assert.equal(calls, 2);
  await sessions.start(player);
  assert.equal(calls, 3);
});

test('the game request budgets are independent and recover after their time window', t => {
  let now = 0;
  const limiter = createRateLimiter({ now: () => now });
  t.after(() => limiter.close());
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: {}, method: 'POST' };
  for (const name of ['start', 'act', 'retry']) {
    const path = '/api/game/' + name;
    const { max, windowMs } = API_LIMITS['POST ' + path];
    for (let i = 0; i < max; i++) assert.equal(limiter.retryAfter(req, path), 0);
    assert.equal(limiter.retryAfter(req, path), windowMs / 1000);
  }
  now = 60000;
  for (const name of ['start', 'act', 'retry']) assert.equal(limiter.retryAfter(req, '/api/game/' + name), 0);
});

test('expiry sweep retries failed writes on its own and forgets old receipts and sessions', async t => {
  let now = 0, writes = 0;
  const timer = t.mock.method(globalThis, 'setInterval', () => ({ unref() {} }));
  const { sessions, rows } = fixture(t, { now: () => now, store: {
    async add(row) {
      if (++writes === 1) throw Error('temporary');
      rows.set(row.id, row);
    }
  } });
  const [sweep, interval] = timer.mock.calls[0].arguments;
  timer.mock.restore();
  const final = await untilLast(sessions);
  const { receipt } = await sessions.act(final);
  assert.equal(receipt.saved, false);
  now += interval;
  sweep();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes, 2);
  assert.equal(rows.size, 1);
  now += 31 * 60000;
  sweep();
  await assert.rejects(sessions.act(final), /SESSION_EXPIRED/);
  assert.equal((await sessions.retry(receipt)).saved, true);
  now += 24 * 3600000;
  sweep();
  await assert.rejects(sessions.retry(receipt), /RECEIPT_EXPIRED/);
  assert.equal(writes, 2);
});

test('local HTTP rejects untrusted result submissions and malformed moves, keeps solutions private', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cinebattle-qa-'));
  const server = createAppServer({ catalog: async () => films, dataFile: join(dir, 'results.json'), gameOptions: { random } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true }); });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/';
  const post = (name, body, type = 'application/json') => fetch(url + name, {
    method: 'POST', headers: { 'Content-Type': type }, body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  const old = { ...player, score: 0, health: 0, id: 'a'.repeat(32), completedRounds: 5 };
  assert.equal((await post('results?includePlace=1', old)).status, 410);
  assert.equal((await post('game/start', player, 'text/plain')).status, 415);
  for (const body of ['{', '[]', 'null', { ...player, nickname: ' ' }, { ...player, mode: 'other' },
    { ...player, anonymous: 'false' }, { ...player, nickname: 'x'.repeat(25) }]) {
    assert.equal((await post('game/start', body)).status, 400);
  }
  const response = await post('game/start', player);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { token, version, offer } = await response.json();
  const frame = await (await post('game/act', { action: 'reward', token, version, item: offer[0] })).json();
  assert.equal(frame.frame, 'still9');
  assert.doesNotMatch(JSON.stringify(frame), /Премьера|Проба|Still |kinopoiskId|aliases|eventSeed/);
  assert.equal((await post('game/act', { token, version, action: 'ready' })).status, 409);
  assert.deepEqual(await (await fetch(url + 'leaderboard')).json(), []);
});
