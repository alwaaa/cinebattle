import test from 'node:test';
import assert from 'node:assert/strict';
import { requestMove, retryResult } from '../src/session-api.js';
import { createPendingResults } from '../src/local-results.js';
import { createResultQueue } from '../src/results-api.js';

function local(t, fetcher) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: new URL('http://127.0.0.1:8000') } });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'window', prior);
    else delete globalThis.window;
  });
  t.mock.method(globalThis, 'fetch', fetcher);
}
const move = { action: 'skip', version: 3, token: 'test-only' };

test('lost reply and server outage replay only the same action after manual confirmation', async t => {
  let attempts = 0, waits = 0;
  local(t, async (url, opts) => {
    assert.equal(url, './api/game/act');
    assert.equal(opts.method, 'POST');
    assert.deepEqual(JSON.parse(opts.body), move);
    if (++attempts === 1) throw Error('disconnected');
    if (attempts === 2) return new Response(null, { status: 503 });
    return Response.json({ version: 4, completed: 1 });
  });
  const result = await requestMove(move, new AbortController().signal, () => {
    waits++;
    assert.equal(waits, 1);
  });
  assert.equal(attempts, 3);
  assert.equal(waits, 1);
  assert.deepEqual(result, { version: 4, completed: 1 });
});

test('rate limit pauses before re-sending, expired or stale actions and cancellation stop retries', async t => {
  let status = 429, calls = 0, waits = 0;
  const controller = new AbortController();
  local(t, async () => {
    calls++;
    if (controller.signal.aborted) throw controller.signal.reason;
    return new Response(null, { status });
  });
  await assert.rejects(requestMove(move, controller.signal, () => {
    assert.equal(calls, 1);
    waits++;
    status = 409;
  }), { status: 409 });
  assert.equal(waits, 1);
  for (status of [400, 404, 410, 415]) {
    await assert.rejects(requestMove(move, controller.signal, () => assert.fail()), { status });
  }
  controller.abort();
  await assert.rejects(requestMove(move, controller.signal, () => assert.fail()), { name: 'AbortError' });
  assert.equal(calls, 7);
});

test('offline receipt recovery sends the id only, does not upload older local scores, handles expired confirmation', async t => {
  const values = new Map(), id = 'a'.repeat(32);
  const storage = () => ({
    get length() { return values.size; }, key: i => [...values.keys()][i],
    setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key), getItem: key => values.get(key)
  });
  createPendingResults(storage).add({ id, score: 100, health: 0, nickname: 'Игрок', anonymous: false });
  const pending = () => createPendingResults(storage, true);
  createResultQueue({ pending: pending(), online: () => false, send: retryResult }).add({ id });
  assert.deepEqual(pending().list().map(x => x.result), [{ id }]);
  let status = 503;
  local(t, async (url, { body }) => {
    assert.equal(url, './api/game/retry');
    assert.deepEqual(JSON.parse(body), { id });
    return status === 200 ? Response.json({ saved: true, place: 2 }) : new Response(null, { status });
  });
  assert.deepEqual(await retryResult({ id, score: 100 }), { status: 'retry' });
  status = 200;
  const notices = [];
  await createResultQueue({ pending: pending(), send: retryResult, onStatus: data => notices.push(data) }).resume();
  assert.equal(notices.at(-1).status, 'saved');
  assert.equal(notices.at(-1).place, 2);
  assert.equal(pending().list().length, 0);
  assert.equal(createPendingResults(storage).list().length, 1);
  status = 410;
  assert.deepEqual(await retryResult({ id }), { status: 'rejected' });
});
