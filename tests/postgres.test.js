import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import pg from 'pg';
import pgUtils from 'pg/lib/utils.js';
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
  const server = createAppServer({ legacyApi: true, pool });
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

test('pg preserves bigint scores and JSONB item history on insert and both leaderboard queries', async t => {
  const score = Number.MAX_SAFE_INTEGER - 2;
  const pool = new EventEmitter();
  const nickname = 'Забег';
  const items = ['second_take', 'popcorn', 'popcorn'];
  let storedScore;
  let storedItems;
  pool.end = async () => {};
  pool.query = async (sql, params) => {
    if (sql.includes('INSERT INTO')) {
      assert.deepEqual(params.slice(3, 7), [score, 0, 'endless', 17]);
      assert.match(sql, /\$8::jsonb/);
      storedScore = pgUtils.prepareValue(params[3]);
      storedItems = pgUtils.prepareValue(params[7]);
      assert.equal(storedScore, String(score));
      assert.equal(storedItems, JSON.stringify(items));
    }
    if (sql.includes('WITH top')) {
      assert.match(sql, /WHERE mode = \$4\s+ORDER BY/);
      assert.match(sql, /'completedRounds', completed_rounds/);
      assert.match(sql, /'items', items/);
      assert.deepEqual(params, [100, 10, 1, 'endless']);
      const entries = pg.types.getTypeParser(114)(JSON.stringify([{
        nickname, score: storedScore, health: 0, completedRounds: 17, items: JSON.parse(storedItems)
      }]));
      return { rows: [{ total: 1, entries }] };
    }
    if (sql.includes('SELECT id,')) {
      assert.match(sql, /WHERE mode = \$2\s+ORDER BY/);
      assert.match(sql, /completed_rounds, items, created_at/);
      assert.deepEqual(params, [100, 'endless']);
      return { rows: [{
        id: 'b'.repeat(32), nickname, score: pg.types.getTypeParser(20)(storedScore), health: 0,
        completed_rounds: pg.types.getTypeParser(20)('17'), items: pg.types.getTypeParser(3802)(storedItems), created_at: new Date()
      }] };
    }
    return { rows: [] };
  };
  const server = createAppServer({ legacyApi: true, pool });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const response = await fetch(base + '/api/results?includePlace=1', {
    method: 'POST',
    body: JSON.stringify({ id: 'b'.repeat(32), anonymous: false, nickname, score, health: 0, mode: 'endless', completedRounds: 17, items })
  });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { saved: true, place: 1 });
  const unpaged = await (await fetch(base + '/api/leaderboard?mode=endless')).json();
  const paged = await (await fetch(base + '/api/leaderboard?mode=endless&page=1')).json();
  assert.deepEqual(unpaged, [{ nickname, score, health: 0, completedRounds: 17, items }]);
  assert.deepEqual(paged.entries, unpaged);
  assert.equal(paged.gameMode, 'endless');
});
