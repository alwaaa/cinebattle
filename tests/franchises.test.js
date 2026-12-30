import test from 'node:test';
import assert from 'node:assert/strict';
import { franchises } from '../src/franchises.js';
import { createAnswerIndex } from '../src/answer-validation.js';
import { catalogAnswerAliases } from '../server/catalog-answers.js';
import { createClassicRoundSource, createEndlessRoundSource } from '../src/movie-catalog.js';
import { createRun, resolveRound, roundDurationMs } from '../rules.js';
import { acquireItem } from '../src/inventory.js';
import { ITEMS } from '../src/items.js';
import { DAVEL } from '../src/boss-config.js';
import { createEventManager } from '../src/event-manager.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { createBossBattle } from '../src/boss-battle.js';
import { createRunHistory, EVENT_HISTORY_VERSION } from '../src/run-history.js';
import { validateResult } from '../server/results.js';

function film(kinopoiskId, title, ...aliases) {
  return { kinopoiskId, title, aliases: catalogAnswerAliases(kinopoiskId, aliases, [title]), frames: ['frame'] };
}

const films = [
  film(5619, 'Звёздные войны: Эпизод 3 – Месть ситхов'),
  film(844, 'Звёздные войны: Эпизод 2 – Атака клонов'),
  film(301, 'Матрица', 'The Matrix'),
  film(299, 'Матрица: Перезагрузка', 'The Matrix Reloaded'),
  film(5928, 'Один дома 2: Затерянный в Нью-Йорке'),
  film(322, 'Гарри Поттер и узник Азкабана'),
  film(689, 'Гарри Поттер и философский камень'),
  film(12340, 'Чужие среди нас'),
  film(406, 'Чужие', 'Aliens'),
  film(64187, 'Пила: Игра на выживание', 'Saw')
];

test('unique franchise and movie IDs, normalized standalone answers only', () => {
  assert.equal(new Set(franchises.map(f => f.id)).size, franchises.length);
  const ids = franchises.flatMap(f => f.movieIds);
  assert.equal(new Set(ids).size, ids.length);
  for (const { name, en, movieIds } of franchises) {
    for (const kinopoiskId of movieIds) {
      const movie = { kinopoiskId, title: 'Тестовый фильм' };
      const index = createAnswerIndex([movie]);
      for (const input of [name, ...en]) assert.equal(index.classify(input, movie), 'partial', input);
    }
  }
});

test('exact parts, conflicting aliases, wrong installments, typos and unrelated movies', () => {
  const movies = structuredClone(films);
  movies[3].aliases.push('Матрица', 'The Matrix');
  movies[5].aliases.push('Гарри Поттер');
  movies[6].aliases.push('Гарри Поттер');
  const index = createAnswerIndex(movies);
  function check(i, kind, ...values) {
    for (const value of values) assert.equal(index.classify(value, movies[i]), kind, value);
  }
  check(0, 'exact', 'Звёздные войны. Эпизод III — Месть ситхов', 'Звёздные войны 3', 'Звездные войны Ⅲ',
    'Звёздные войны Эпизод 3', 'Месть ситхов', 'Star Wars 3', 'Revenge of the Sith', 'Месть ситхоов');
  check(0, 'partial', ' «ЗВЕЗДНЫЕ   войны!» ', 'Star Wars');
  check(0, 'incorrect', 'Звёздные войны 2', 'Звёздные войны IV', 'Star Wras 4', 'Атака клонов',
    'Звёздный путь', 'Звёздные', 'Месть', 'Star Wars Episode II', 'Star Wars 3 extra', '');
  check(2, 'exact', 'Матрица', 'The Matrix');
  check(2, 'incorrect', 'МатрицаII', 'Матрица 2');
  check(3, 'partial', 'Матрица', 'The Matrix');
  check(3, 'exact', 'Матрица 2', 'Матрица II', 'Матрциа: Перезагрузка');
  check(3, 'incorrect', 'Матрица 3', 'Матрциа III', 'Матрица: Революция');
  check(4, 'partial', 'Один дома');
  check(4, 'incorrect', 'Один дома 3');
  check(5, 'exact', 'Узник Азкабана');
  check(5, 'partial', 'Гарри Поттер');
  check(5, 'incorrect', movies[6].title, 'Harry Potter IV');
  check(7, 'incorrect', 'Чужой', 'Чужие', 'Alien');
  check(8, 'partial', 'Alien', 'Чужой');
  check(9, 'exact', 'Saw');
});

test('both round sources retain classification after frame loading', async () => {
  for (const create of [createClassicRoundSource, createEndlessRoundSource]) {
    const controller = new AbortController();
    const source = await create(films, controller.signal, async () => ({}));
    for (let i = 0; i < films.length; i++) {
      const round = await source.nextRound();
      assert.equal(round.classifyAnswer(round.title), 'exact');
      if (round.kinopoiskId === 5619) assert.equal(round.classifyAnswer('Star Wars'), 'partial');
    }
    controller.abort();
  }
});

function equipped(...ids) {
  return ids.reduce((state, id) => acquireItem(state, ITEMS.find(item => item.id === id)), createRun());
}

test('partial rounds use time, passive modifiers and one final rounding', () => {
  assert.equal(resolveRound(createRun(), 'partial', 0).earned, 2500);
  assert.equal(resolveRound(createRun(), 'partial', 8175).earned, 1251);
  assert.equal(resolveRound(equipped('burning_ticket'), 'partial', 8175).earned, 2501);
  assert.equal(resolveRound(equipped('blood_contract'), 'partial', 0).earned, 5000);
  assert.equal(resolveRound(equipped('post_credits'), 'partial', 0, undefined, { roundNumber: 5 }).earned, 6250);
  const expired = resolveRound(createRun(), 'partial', 15000);
  assert.equal(expired.inventory.previousRound.outcome, 'timeout');
  assert.equal(expired.health, 80);
  assert.equal(expired.partial, 0);
});

test('partial is neutral for streaks, cycles, charges, healing and damage', () => {
  let state = equipped('oscar', 'perfect_take', 'film_camera', 'directors_clapper', 'second_take',
    'stand_in', 'energy_drink', 'blood_contract', 'word_of_mouth', 'editing_scissors', 'stunt_double');
  for (let i = 0; i < 3; i++) state = resolveRound(state, true, 500);
  state.health = 60;
  const before = structuredClone(state.inventory);
  const next = resolveRound(state, 'partial', 500);
  assert.equal(next.earned, 14750); // (1 + 1.5 + 0.45) × 2 × 2500, no fourth-answer bonus
  assert.equal(next.health, 60);
  assert.equal(next.correct, 3);
  assert.equal(next.partial, 1);
  assert.deepEqual(next.inventory, { ...before, previousRound: { roundNumber: 4, elapsedMs: 500, outcome: 'partial' } });
  const fourth = resolveRound(next, true, 500);
  assert.equal(fourth.inventory.progress.oscar.bonusHundredths, 50);
  assert.equal(fourth.earned, 88500);
});

test('next-round effects expire, pending recovery waits for exact, studio pauses and horror advances', () => {
  const miss = resolveRound(equipped('rewind', 'large_cola', 'hero_return', 'sequel'), false, 500);
  assert.equal(roundDurationMs(miss.inventory), 18000);
  const contract = { target: 3, progress: 2, reward: 25000, penalty: 10 };
  miss.events = { contract, horror: { factor: 2, left: 1 }, scoreHundredths: 50 };
  const next = resolveRound(miss, 'partial', 500);
  assert.equal(next.earned, 15000);
  assert.equal(next.health, 80);
  assert.equal(roundDurationMs(next.inventory), 15000);
  assert.deepEqual(next.events, { contract, scoreHundredths: 50 });
  const exact = resolveRound(next, true, 500);
  assert.equal(exact.earned, 7500);
  assert.equal(exact.score, 47500);
  assert.equal(exact.health, 90);
  assert.equal(exact.inventory.counts.rewind, 2);
});

test('partial boss hits preserve rehearsal, finish the fight and award victory once', () => {
  const run = equipped('blood_contract');
  run.events.rehearsal = { attack: 5, defense: true };
  const fight = createBossBattle(DAVEL, 20, run);
  function answer(outcome) {
    assert.ok(fight.beginQuestion());
    return fight.answer(outcome, 300);
  }
  assert.equal(answer('partial').loss, 10);
  assert.equal(answer('mistake').blocked, true);
  assert.equal(answer('correct').loss, 25);
  assert.equal(answer('correct').loss, 25);
  for (let i = 0; i < 4; i++) assert.equal(answer('partial').loss, 10);
  assert.equal(fight.battle.status, 'won');
  assert.equal(fight.battle.playerHp, 100);
  assert.equal(fight.battle.partial, 5);
  assert.equal(fight.reward.state.score, 50000);
  assert.equal(fight.reward.state.events.rehearsal, undefined);
  assert.equal(fight.beginQuestion(), false);
});

test('classic replay recalculates modifiers and seeded horror, rejects forged totals and late answers', () => {
  const history = createRunHistory(EVENT_HISTORY_VERSION, 2);
  for (let i = 1; i <= 10; i++) {
    if (i === 8) history.recordEvent({ record: ['horror', 0], items: [] });
    history.record('partial', 100, i % 2 ? 'directors_cut' : undefined);
  }
  const result = { ...history.result(), anonymous: true, mode: 'classic', completedRounds: 10,
    id: 'a'.repeat(32), health: 100, score: 32500 };
  assert.equal(validateResult(result).score, 32500);
  for (const change of [{ score: 65000, partialAnswerMultiplier: 1 }, { health: 80 },
    { eventHistory: [['horror', 1]] }, { roundHistory: result.roundHistory.with(1, ['partial', 17000]) },
    { roundHistory: result.roundHistory.with(1, ['unknown', 100]) }]) {
    assert.throws(() => validateResult({ ...result, ...change }));
  }
});

test('endless replay requires a completed boss fight and correct post-victory health', () => {
  const history = createRunHistory(EVENT_HISTORY_VERSION, 2);
  for (let i = 1; i <= 19; i++) history.record('partial', 100, i % 2 ? 'directors_cut' : undefined);
  const questions = Array.from({ length: 10 }, () => ['partial', 500]);
  history.recordBoss({ battle: { bossId: DAVEL.id }, questions });
  for (let i = 21; i <= 25; i++) history.record('mistake', 100, i === 23 || i === 25 ? 'directors_cut' : undefined);
  const result = { ...history.result(), anonymous: true, mode: 'endless', completedRounds: 25,
    id: 'b'.repeat(32), health: 0, score: 97500 };
  const events = createEventManager(2);
  for (const roundNumber of [8, 15, 22]) {
    const pending = events.open(createRun(), { mode: ENDLESS_MODE, roundNumber });
    result.eventHistory.push(pending.choose(-1).record);
  }
  assert.equal(validateResult(result).score, 97500);
  questions.pop();
  assert.throws(() => validateResult(result));
});
