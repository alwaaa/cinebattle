import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlayer, ANONYMOUS_NAME } from '../src/player.js';
import { validateResult } from '../server/results.js';
import { rankResults } from '../src/rank-results.js';
import { leaderboardPage, paginateResults, sortLeaderboard } from '../src/leaderboard-pages.js';
import { createAppServer } from '../server/index.js';
import { maxRunScore, resolveRound } from '../rules.js';
import { ITEMS } from '../src/items.js';
import { acquireItem, createInventory } from '../src/inventory.js';

const sample = { nickname: 'Киноман', anonymous: false, score: 12000, health: 80, id: 'a'.repeat(32) };

test('пагинация показывает топ-100 на 10 страницах', () => {
  const entries = Array.from({ length: 125 }, (_, index) => index);
  for (let page = 1; page <= 10; page++) {
    assert.deepEqual(paginateResults(entries, page), {
      entries: entries.slice((page - 1) * 10, page * 10), page, pages: 10
    });
  }
  assert.deepEqual(paginateResults(entries, 11), paginateResults(entries, 10));
  assert.deepEqual(paginateResults(entries.slice(0, 11), 2), { entries: [10], page: 2, pages: 2 });
  assert.deepEqual(paginateResults([], 1), { entries: [], page: 1, pages: 1 });
});

test('сортировка по столбцам действует до пагинации и сохраняет места', () => {
  const entries = Array.from({ length: 101 }, (_, index) => ({
    nickname: index === 23 ? 'Анна' : 'Яна',
    score: 101 - index,
    health: index,
    completedRounds: index === 22 ? undefined : index + 2
  }));
  const firstPlace = (column, direction) =>
    paginateResults(sortLeaderboard(entries, column, direction), 1).entries[0].place;
  assert.equal(firstPlace('place', 'ascending'), 1);
  assert.equal(firstPlace('place', 'descending'), 100);
  assert.equal(firstPlace('nickname', 'ascending'), 24);
  assert.equal(firstPlace('score', 'ascending'), 100);
  assert.equal(firstPlace('score', 'descending'), 1);
  assert.equal(firstPlace('health', 'descending'), 100);
  assert.equal(firstPlace('completedRounds', 'descending'), 100);
  assert.equal(sortLeaderboard(entries, 'completedRounds', 'ascending').at(-1).place, 23);
});

test('пьедестал занимает три места только на первой странице в порядке рейтинга', () => {
  const entries = Array.from({ length: 22 }, (_, i) => ({
    nickname: `Игрок ${i}`, score: 100 - i, health: i, completedRounds: 50 - i
  }));
  const places = rows => rows.map(row => row.place);
  const first = leaderboardPage(entries, 'place', 'ascending', 1);
  assert.deepEqual(places(first.leaders), [2, 1, 3]);
  assert.deepEqual(places(first.rows), [4, 5, 6, 7, 8, 9, 10]);
  assert.equal(first.pages, 3);
  const second = leaderboardPage(entries, 'place', 'ascending', 2);
  assert.deepEqual(second.leaders, []);
  assert.deepEqual(places(second.rows), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  for (const column of ['place', 'nickname', 'score', 'health', 'completedRounds']) {
    for (const direction of ['ascending', 'descending']) {
      if (column === 'place' && direction === 'ascending') continue;
      const sorted = leaderboardPage(entries, column, direction, 1);
      assert.deepEqual(sorted.leaders, []);
      assert.deepEqual(sorted.rows, sortLeaderboard(entries, column, direction).slice(0, 10));
    }
  }
});

test('пустой и неполный пьедестал показывают только занятые места', () => {
  for (const expected of [[], [1], [2, 1], [2, 1, 3]]) {
    const entries = expected.map(() => ({ nickname: 'Киноман', score: 2000 }));
    const { leaders, rows } = leaderboardPage(entries, 'place', 'ascending', 1);
    assert.deepEqual(leaders.map(entry => entry.place), expected);
    assert.deepEqual(rows, []);
  }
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

test('граница очков учитывает пять наград, стаки и сильные сочетания предметов', () => {
  const maxScore = maxRunScore();
  assert.equal(maxScore, 528750);
  // The fifth-round bonus raises the bound when round five is the finale.
  assert.equal(maxRunScore({ rounds: 5, rewardEvery: 2 }), 123750);
  assert.equal(validateResult({ ...sample, score: maxScore, health: 0 }).score, maxScore);
  assert.throws(() => validateResult({ ...sample, score: maxScore + 1 }));

  let state = { health: 100, maxHealth: 100, score: 0, correct: 0, inventory: createInventory() };
  for (const id of ['devils_deal', 'devils_deal', 'devils_deal', 'devils_deal', 'adrenaline']) {
    state = acquireItem(state, ITEMS.find(item => item.id === id));
    state = resolveRound(resolveRound(state, true, 0), true, 0);
  }
  assert.equal(state.health, 7);
  assert.equal(state.score, 285000);
  assert.equal(validateResult({ ...sample, score: state.score, health: state.health }).score, state.score);

  const ticket = ITEMS.find(item => item.id === 'burning_ticket');
  state = { health: 100, maxHealth: 100, score: 0, correct: 0, inventory: createInventory() };
  for (let i = 0; i < 5; i++) {
    state = acquireItem(state, ticket);
    state = resolveRound(resolveRound(state, true, 0), true, 0);
  }
  assert.equal(state.score, 200000);
  const result = { ...sample, mode: 'classic', completedRounds: 10, score: state.score, health: state.health };
  assert.equal(validateResult(result).score, state.score);
});

test('классический валидатор принимает результаты с новыми условными бонусами', () => {
  const rewards = ['post_credits', 'hero_return', 'full_house', 'sequel', 'premiere'];
  let state = { health: 100, maxHealth: 100, score: 0, correct: 0, inventory: createInventory() };
  for (let roundNumber = 1; roundNumber <= 10; roundNumber++) {
    if (roundNumber % 2 === 1) {
      state = acquireItem(state, ITEMS.find(item => item.id === rewards[(roundNumber - 1) / 2]));
    }
    state = resolveRound(state, roundNumber !== 4, 500, undefined, { roundNumber });
    if (roundNumber === 5) assert.equal(state.earned, 17500);
    if (roundNumber === 10) assert.equal(state.earned, 32813);
  }
  const result = { ...sample, mode: 'classic', completedRounds: 10, score: state.score, health: state.health };
  assert.equal(validateResult(result).score, state.score);
});

test('проверка типов, корректности Unicode и точного формата идентификатора', () => {
  for (const patch of [
    { nickname: {} }, { nickname: '\ud800' }, { nickname: 'a\u0000' }, { nickname: 'a'.repeat(25) },
    { nickname: 42, anonymous: true }, { score: 1.5 }, { score: '100' }, { health: -1 }, { health: null },
    { id: sample.id + '\n' }, { id: sample.id.toUpperCase() }, { id: 'x'.repeat(32) }, { id: 1 }
  ]) assert.throws(() => validateResult({ ...sample, ...patch }));
  assert.equal(validateResult({ ...sample, nickname: '  Кино  фан 🎬  ' }).nickname, 'Кино фан 🎬');
});

test('валидатор различает ограничения режимов и принимает старые записи без числа раундов', () => {
  const classic = { ...sample, mode: 'classic', completedRounds: 10 };
  const endless = { ...sample, mode: 'endless', completedRounds: 16, health: 0, score: maxRunScore() + 1 };
  assert.equal(validateResult(endless).score, endless.score);
  assert.equal(validateResult(classic).completedRounds, 10);
  assert.throws(() => validateResult({ ...classic, completedRounds: 9 }));
  assert.equal(validateResult({ ...classic, completedRounds: 9, health: 0 }).health, 0);
  assert.equal(validateResult(sample).mode, 'classic');
  assert.equal(Object.hasOwn(validateResult(sample), 'completedRounds'), false);
  assert.throws(() => validateResult({ ...classic, score: endless.score }));
  for (const patch of [
    { mode: 'unknown' }, { health: 1 }, { completedRounds: undefined }, { completedRounds: 0 },
    { completedRounds: 2.5 }, { score: Number.MAX_SAFE_INTEGER + 1 }
  ]) assert.throws(() => validateResult({ ...endless, ...patch }));
  for (const completedRounds of [0, 11, undefined]) {
    assert.throws(() => validateResult({ ...classic, completedRounds }));
  }
});

test('JSON-рейтинг разделяет режимы до топ-100 и сохраняет большой счёт точно', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cinebattle-'));
  const dataFile = join(dir, 'results.json');
  const legacy = { ...sample, createdAt: '2026-01-01' };
  const score = Number.MAX_SAFE_INTEGER - 2;
  await writeFile(dataFile, JSON.stringify([legacy, ...Array.from({ length: 100 }, (_, i) => ({
    ...legacy, id: i.toString(16).padStart(32, '0'), mode: 'endless', completedRounds: 20,
    score: score - i - 1, health: 0
  }))]));
  const server = createAppServer({ legacyApi: true, dataFile });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const board = query => fetch(base + '/api/leaderboard' + query);
  const response = await fetch(base + '/api/results', {
    method: 'POST',
    body: JSON.stringify({ ...sample, id: 'b'.repeat(32), mode: 'endless', completedRounds: 17, score, health: 0 })
  });
  assert.equal(response.status, 201);
  assert.equal((await (await board('')).json())[0].score, legacy.score);
  const classic = await (await board('?mode=classic&page=5')).json();
  assert.deepEqual(classic, { entries: [{ nickname: sample.nickname, score: sample.score, health: 80 }], page: 1, pages: 1, gameMode: 'classic' });
  const endless = await (await board('?mode=endless&page=1')).json();
  assert.equal(endless.gameMode, 'endless');
  assert.equal(endless.pages, 10);
  assert.deepEqual(endless.entries[0], { nickname: sample.nickname, score, health: 0, completedRounds: 17 });
  assert.equal(endless.entries[1].completedRounds, 20);
  const unpaged = await (await board('?mode=endless')).json();
  assert.equal(unpaged.length, 100);
  assert.deepEqual(unpaged.slice(0, 10), endless.entries);
  const last = await (await board('?mode=endless&page=10')).json();
  assert.deepEqual(last, { entries: unpaged.slice(90), gameMode: 'endless', page: 10, pages: 10 });
  const full = await (await board('?mode=endless&page=1&all=1')).json();
  assert.deepEqual(full, { entries: unpaged, gameMode: 'endless', page: 1, pages: 1 });
  assert.equal((await board('?mode=unknown')).status, 400);
  const entries = JSON.parse(await readFile(dataFile, 'utf8'));
  assert.deepEqual(entries[0], legacy);
  assert.equal(entries.at(-1).completedRounds, 17);
});

test('API сохраняет результаты, не дублирует повтор и отдаёт статические файлы', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cinebattle-'));
  const server = createAppServer({ legacyApi: true, dataFile: join(dir, 'results.json') });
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
    const items = ['golden_ticket', 'popcorn', 'retired_item', 'popcorn'];
    assert.equal((await post({ ...sample, id: 'b'.repeat(32), anonymous: true, score: 14000, items })).status, 201);
    assert.equal((await post({ ...sample, id: 'c'.repeat(32), score: 82500, health: 150, items: [] })).status, 201);
    assert.equal((await post({ ...sample, items: ['<img>'] })).status, 400);
    assert.equal((await post({ ...sample, score: 2 ** 31 })).status, 400);
    const entries = await (await fetch(base + '/api/leaderboard')).json();
    assert.deepEqual(entries, [
      { nickname: 'Киноман', score: 82500, health: 150, items: [] },
      { nickname: ANONYMOUS_NAME, score: 14000, health: 80, items },
      { nickname: 'Киноман', score: 12000, health: 80 }
    ]);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
