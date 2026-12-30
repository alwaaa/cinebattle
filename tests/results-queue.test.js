import test from 'node:test';
import assert from 'node:assert/strict';
import { createPendingResults, getLocalLeaderboard } from '../src/local-results.js';
import { createResultQueue } from '../src/results-api.js';

function memoryStorage() {
  const entries = new Map();
  return {
    get length() { return entries.size; },
    key(i) { return [...entries.keys()][i] ?? null; },
    getItem(id) { return entries.get(id) ?? null; },
    setItem(id, value) { entries.set(id, value); },
    removeItem(id) { entries.delete(id); }
  };
}

const result = digit => ({ id: digit.repeat(32), anonymous: false, nickname: 'Кино', score: 100, health: 80 });
const tick = () => new Promise(resolve => setImmediate(resolve));

test('ordinary and boss partial outcomes survive offline reload and retry', async () => {
  const storage = memoryStorage();
  const entry = { ...result('b'), historyVersion: 3, eventSeed: 0, eventHistory: [],
    roundHistory: [['partial', 100, 'oscar'], ['boss', 'davel', [['partial', 200]]]] };
  createResultQueue({ pending: createPendingResults(() => storage), online: () => false }).add(entry);
  const sent = [];
  const queue = createResultQueue({ pending: createPendingResults(() => storage), retryDelays: [],
    send: async body => {
      sent.push(body);
      return { status: sent.length === 1 ? 'retry' : 'saved' };
    } });
  await queue.resume();
  await queue.resume();
  assert.deepEqual(sent, [entry, entry]);
  assert.equal(storage.length, 0);
});

test('offline runs survive reload, and saving one result leaves the others intact', async () => {
  const storage = memoryStorage();
  const pending = createPendingResults(() => storage);
  const first = createResultQueue({ pending, online: () => false, send: () => assert.fail() });
  first.add(result('a'));
  first.add(result('b'));
  storage.setItem('cinebattle:pending:v1:' + 'c'.repeat(32), '{broken json');
  // Another tab can enqueue independently without overwriting existing results.
  createPendingResults(() => storage).add(result('d'));
  const reopened = createPendingResults(() => storage);
  const order = [];
  const queue = createResultQueue({ pending: reopened, send: async entry => {
    assert.ok(reopened.list().some(({ result }) => result.id === entry.id));
    order.push(entry.id[0]);
    return { status: 'saved' };
  } });
  await queue.resume();
  assert.deepEqual(order, ['a', 'b', 'd']);
  assert.equal(storage.length, 1);
  assert.deepEqual(reopened.list(), []);
});

test('an in-flight result is retained until acknowledgement, including when a new game finishes', async () => {
  const memory = memoryStorage();
  const pending = createPendingResults(() => memory);
  const calls = [];
  let release;
  const acknowledgement = new Promise(resolve => { release = resolve; });
  const queue = createResultQueue({ pending, send: async entry => {
    calls.push(entry.id[0]);
    if (entry.id === result('a').id) await acknowledgement;
    return { status: 'saved' };
  } });
  queue.add(result('a'));
  queue.add(result('b'));
  assert.deepEqual(calls, ['a']);
  assert.equal(pending.list().length, 2);
  release();
  await tick();
  assert.deepEqual(calls, ['a', 'b']);
  assert.deepEqual(pending.list(), []);
});

test('transient failures retain the original ID and have a finite retry budget', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const memory = memoryStorage();
  const pending = createPendingResults(() => memory);
  const statuses = t.mock.fn();
  const send = t.mock.fn(async () => ({ status: 'retry', delay: 50 }));
  const queue = createResultQueue({ pending, send, retryDelays: [10, 20], onStatus: statuses });
  queue.add(result('a'));
  await tick();
  t.mock.timers.tick(49);
  assert.equal(send.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await tick();
  t.mock.timers.tick(50);
  await tick();
  t.mock.timers.tick(1000);
  await tick();
  assert.equal(send.mock.callCount(), 3);
  assert.ok(send.mock.calls.every(({ arguments: args }) => args[0].id === result('a').id));
  assert.equal(pending.list().length, 1);

  const recovered = createResultQueue({ pending, send: async () => ({ status: 'saved' }), onStatus: statuses });
  await recovered.resume();
  assert.equal(pending.list().length, 0);
  assert.equal(statuses.mock.calls.at(-1).arguments[0].status, 'saved');
});

test('permanently invalid results are marked and do not block later results or retry on reload', async () => {
  const memory = memoryStorage();
  const pending = createPendingResults(() => memory);
  pending.add(result('a'));
  pending.add(result('b'));
  const queue = createResultQueue({ pending, send: async entry => ({
    status: entry.id === result('a').id ? 'rejected' : 'saved'
  }) });
  await queue.resume();
  assert.equal(memory.length, 1);
  await createResultQueue({ pending: createPendingResults(() => memory), send: () => assert.fail() }).resume();
});

test('unavailable storage keeps new results in memory and local leaderboard reads tolerate corruption', async t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const deny = () => { throw new Error('Storage unavailable'); };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: deny });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  const pending = createPendingResults();
  assert.equal(pending.add(result('a')), false);
  assert.equal(pending.list()[0].durable, false);
  assert.deepEqual(getLocalLeaderboard(), []);
  await createResultQueue({ pending, send: async () => ({ status: 'saved' }) }).resume();
  assert.deepEqual(pending.list(), []);
  const memory = memoryStorage();
  memory.setItem('cinebattle:results:v1', 'invalid');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memory });
  assert.deepEqual(getLocalLeaderboard(), []);
});

test('HTTP handling requires an explicit save or validation response', async t => {
  const memory = memoryStorage();
  const window = globalThis.window;
  globalThis.window = { location: { hostname: 'alwaaa.github.io' } };
  t.after(() => { globalThis.window = window; });
  const responses = [
    Response.json({ saved: 'true' }, { status: 201 }),
    new Response('Proxy error', { status: 400 }),
    Response.json({ error: 'Ошибка сервера.' }, { status: 503 }),
    Response.json({}, { status: 429 }),
    Response.json({ code: 'INVALID_RESULT' }, { status: 400 }),
    Response.json({ saved: true, place: 10 }, { status: 201 })
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const pending = createPendingResults(() => memory);
  pending.add(result('a'));
  pending.add(result('b'));
  const statuses = t.mock.fn();
  const queue = createResultQueue({ pending, online: () => true, retryDelays: [], onStatus: statuses });
  for (let attempt = 0; attempt < 4; attempt++) {
    await queue.resume();
    assert.equal(pending.list().length, 2);
  }
  await queue.resume();
  assert.deepEqual(pending.list(), []);
  assert.equal(memory.length, 1);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [url, options] }) => [
    url, options.method, JSON.parse(options.body).id[0]
  ]), ['a', 'a', 'a', 'a', 'a', 'b'].map(id => ['https://cinebattle.onrender.com/api/results?includePlace=1', 'POST', id]));
  assert.deepEqual(statuses.mock.calls.at(-1).arguments, [
    { id: result('b').id, durable: true, status: 'saved', place: 10 }
  ]);
});

test('a static preview still saves results to its local leaderboard', async t => {
  const memory = memoryStorage();
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const window = globalThis.window;
  globalThis.window = { location: { hostname: 'localhost', port: '8080' } };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memory });
  t.after(() => {
    globalThis.window = window;
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  const { createResultQueue, getLeaderboard } = await import('../src/results-api.js?static-preview');
  const pending = createPendingResults();
  pending.add({ ...result('a'), roundHistory: [['correct', 500, 'film_camera']] });
  const endless = { ...result('b'), mode: 'endless', completedRounds: 20, score: Number.MAX_SAFE_INTEGER - 2, health: 0 };
  pending.add(endless);
  await createResultQueue({ pending }).resume();
  const leaderboard = await getLeaderboard();
  assert.equal(leaderboard.mode, 'local');
  assert.equal(leaderboard.entries.length, 1);
  assert.equal(leaderboard.entries[0].id, result('a').id);
  assert.equal(Object.hasOwn(leaderboard.entries[0], 'roundHistory'), false);
  const endlessBoard = await getLeaderboard(1, 'endless');
  assert.equal(endlessBoard.entries.length, 1);
  assert.equal(endlessBoard.entries[0].score, endless.score);
  assert.deepEqual(pending.list(), []);
});

test('the browser refuses to display a classic or unlabelled leaderboard under endless', async t => {
  const window = globalThis.window;
  globalThis.window = { location: { hostname: 'alwaaa.github.io' } };
  t.after(() => { globalThis.window = window; });
  const { getLeaderboard, LeaderboardModeUnavailableError } = await import('../src/results-api.js?leaderboard-modes');
  const legacy = { entries: [{ nickname: 'Classic', score: 100, health: 80 }], page: 1, pages: 1 };
  const endless = { entries: [{ nickname: 'Endless', score: 460000, health: 0 }], page: 1, pages: 1, gameMode: 'endless' };
  const responses = [legacy, legacy.entries, { ...legacy, gameMode: 'classic' }, legacy, endless];
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
  for (let i = 0; i < 3; i++) {
    await assert.rejects(getLeaderboard(1, 'endless'), LeaderboardModeUnavailableError);
  }
  assert.deepEqual((await getLeaderboard(1, 'classic')).entries, legacy.entries);
  assert.deepEqual((await getLeaderboard(1, 'endless')).entries, endless.entries);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [url] }) => new URL(url).searchParams.get('mode')),
    ['endless', 'endless', 'endless', 'classic', 'endless']);
});

test('the full leaderboard loads every page when the API only supports pagination', async t => {
  const window = globalThis.window;
  globalThis.window = { location: { hostname: 'alwaaa.github.io' } };
  t.after(() => { globalThis.window = window; });
  const { getFullLeaderboard } = await import('../src/results-api.js?full-leaderboard');
  const first = { nickname: 'Яна', score: 100, health: 0, completedRounds: 4 };
  const second = { nickname: 'Анна', score: 50, health: 0, completedRounds: 2 };
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    const page = Number(new URL(url).searchParams.get('page'));
    return Response.json({ entries: [page === 1 ? first : second], page, pages: 2, gameMode: 'endless' });
  });
  assert.deepEqual(await getFullLeaderboard('endless'), { entries: [first, second], mode: 'server' });
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [url] }) => new URL(url).searchParams.get('page')), ['1', '2']);
});
