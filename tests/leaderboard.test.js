import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlayer, ANONYMOUS_NAME } from '../src/player.js';
import { validateResult } from '../server/results.js';
import { rankResults } from '../src/rank-results.js';
import { paginateResults } from '../src/leaderboard-pages.js';
import { createAppServer } from '../server/index.js';

const sample = { nickname: 'Киноман', anonymous: false, score: 12000, health: 80, id: 'a'.repeat(32) };

test('пагинация ограничивает выдачу топом 100', () => {
  const entries = Array.from({ length: 125 }, (_, index) => index);
  assert.deepEqual(paginateResults(entries, 5), { entries: entries.slice(80, 100), page: 5, pages: 5 });
  assert.deepEqual(paginateResults(entries, 9), paginateResults(entries, 5));
  assert.deepEqual(paginateResults([], 1), { entries: [], page: 1, pages: 1 });
});

test('ник и анонимность', () => {
  assert.deepEqual(createPlayer('  Кино   фан  ', false), { nickname: 'Кино фан', anonymous: false });
  assert.throws(() => createPlayer('   ', false));
  assert.throws(() => createPlayer('x'.repeat(25), false));
  assert.deepEqual(createPlayer('секрет', true), { nickname: ANONYMOUS_NAME, anonymous: true });
});

test('проверка результата и сортировка', () => {
  assert.throws(() => validateResult({ ...sample, score: -1 }));
  assert.throws(() => validateResult({ ...sample, health: 151 }));
  assert.throws(() => validateResult({ ...sample, health: 10.5 }));
  assert.equal(validateResult({ ...sample, health: 13 }).health, 13);
  assert.throws(() => validateResult({ ...sample, anonymous: 'true' }));
  assert.equal(validateResult({ ...sample, anonymous: true }).nickname, ANONYMOUS_NAME);
  const a = { ...sample, createdAt: '2026-01-01' };
  const b = { ...a, health: 100 };
  const c = { ...a, score: 14000 };
  assert.deepEqual(rankResults([a, b, c]), [c, b, a]);
});

test('API сохраняет результаты, не дублирует повтор и отдаёт статические файлы', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cinebattle-'));
  const server = createAppServer({ dataFile: join(dir, 'results.json') });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = data => fetch(base + '/api/results', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  try {
    assert.equal((await fetch(base + '/')).status, 200);
    assert.equal((await fetch(base + '/src/leaderboard.css')).status, 200);
    assert.equal((await fetch(base + '/src/items.js')).status, 200);
    assert.equal((await fetch(base + '/src/inventory.js')).status, 200);
    assert.equal((await fetch(base + '/src/item-ui.js')).status, 200);
    assert.equal((await fetch(base + '/server/index.js')).status, 404);
    assert.equal((await post(sample)).status, 201);
    const page = await (await fetch(base + '/api/leaderboard?page=1')).json();
    assert.deepEqual(page, { entries: [{ nickname: 'Киноман', score: 12000, health: 80 }], page: 1, pages: 1 });
    assert.equal((await fetch(base + '/api/leaderboard?page=0')).status, 400);
    assert.equal((await post(sample)).status, 201);
    assert.equal((await post({ ...sample, id: 'b'.repeat(32), anonymous: true, score: 14000 })).status, 201);
    assert.equal((await post({ ...sample, id: 'c'.repeat(32), score: 82500, health: 150 })).status, 201);
    assert.equal((await post({ ...sample, score: 2 ** 31 })).status, 400);
    const entries = await (await fetch(base + '/api/leaderboard')).json();
    assert.deepEqual(entries, [
      { nickname: 'Киноман', score: 82500, health: 150 },
      { nickname: ANONYMOUS_NAME, score: 14000, health: 80 },
      { nickname: 'Киноман', score: 12000, health: 80 }
    ]);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
