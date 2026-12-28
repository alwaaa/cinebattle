import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, resolveRound, roundDurationMs } from '../rules.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE as mode } from '../src/endless-mode.js';
import { DAVEL, planRound } from '../src/boss-config.js';
import { createBossBattle } from '../src/boss-battle.js';
import { acquireItem } from '../src/inventory.js';
import { ITEMS } from '../src/items.js';
import { BOSS_HISTORY_VERSION, createRunHistory, MAX_RECORDED_ROUNDS, RESULT_BODY_LIMIT } from '../src/run-history.js';
import { createEndlessRoundSource } from '../src/movie-catalog.js';
import { validateResult } from '../server/results.js';

function answer(fight, outcome = 'correct') {
  assert.ok(fight.beginQuestion());
  const hit = fight.answer(outcome, outcome === 'timeout' ? 10000 : 123.75);
  assert.ok(hit);
  return hit.loss;
}

function win(fight) {
  for (let i = 0; i < 5; i++) answer(fight);
  return fight.reward.state;
}

test('schedule supports priority, custom conditions, explicit rounds, intervals and disabling', () => {
  const run = createRun();
  for (let n = 1; n <= 80; n++) {
    assert.equal(planRound(run, mode, n).boss, n % 20 ? undefined : DAVEL);
  }
  const other = { ...DAVEL, id: 'other' };
  const schedule = { enabled: true, rules: [
    { boss: other, rounds: [1, 3], when: ({ state }) => state.health < 50 },
    { boss: DAVEL, every: 3 }
  ] };
  assert.equal(planRound(run, CLASSIC_MODE, 3, schedule).boss, undefined);
  assert.deepEqual(planRound(run, mode, 3, schedule), { boss: DAVEL, reward: false });
  assert.equal(planRound({ ...run, health: 1 }, mode, 3, schedule).boss, other);
  assert.equal(planRound({ ...run, health: 1 }, mode, 1, schedule).boss, other);
  schedule.enabled = false;
  assert.deepEqual(planRound(run, mode, 3, schedule), { boss: undefined, reward: true });
});

test('one question must be active, accepts a single answer and respects the exact deadline', () => {
  const fight = createBossBattle(DAVEL, 20, createRun());
  const { battle } = fight;
  assert.equal(battle.playerHp, 100);
  assert.equal(battle.bossHp, 100);
  assert.equal(fight.config.questionMs, 10000);
  assert.equal(fight.answer('correct', 0), false);
  assert.ok(fight.beginQuestion());
  assert.equal(fight.beginQuestion(), false);
  assert.equal(fight.answer('timeout', 9999), false);
  assert.equal(fight.answer('correct', 10000), false);
  assert.deepEqual(fight.answer('correct', 9999), { correct: true, loss: 20 });
  assert.equal(fight.answer('mistake', 1), false);
  assert.equal(battle.bossHp, 80);
  for (const outcome of ['mistake', 'timeout', 'skip']) assert.equal(answer(fight, outcome), 20);
  assert.equal(battle.playerHp, 40);
  assert.equal(battle.question, 4);
  assert.equal(battle.correct, 1);
  assert.equal(battle.wrong, 3);
  assert.equal(battle.roundNumber, 20);
  assert.equal(fight.reward, undefined);
});

test('five hits grant exactly one reward, healing missing main HP and skipping only the boss drop', () => {
  for (const [health, maxHealth, expected] of [[20,100,60], [60,100,80], [40,120,80], [100,100,100], [1,100,51]]) {
    const run = { ...createRun(), health, maxHealth, score: 123 };
    const fight = createBossBattle(DAVEL, 20, run);
    for (let i = 0; i < 4; i++) answer(fight, 'mistake');
    const next = win(fight);
    assert.equal(fight.battle.status, 'won');
    assert.equal(fight.battle.playerHp, 20);
    assert.equal(fight.beginQuestion(), false);
    assert.equal(fight.answer('correct', 1), false);
    assert.equal(next.score, 50123);
    assert.equal(next.health, expected);
    assert.equal(fight.reward.heal, expected - health);
    assert.equal(next.correct, run.correct);
    assert.equal(planRound(next, mode, 20).boss, undefined);
    assert.deepEqual(planRound(next, mode, 21), { boss: undefined, reward: false });
    assert.equal(planRound(next, mode, 23).reward, true);
    assert.equal(planRound(next, mode, 40).boss, DAVEL);
  }
});

test('ordinary charges, streaks, modifiers and the previous answer pause and resume intact', () => {
  let run = createRun();
  for (const id of ['second_take', 'editing_scissors', 'film_camera', 'oscar', 'perfect_take',
    'blood_contract', 'hero_return', 'large_cola', 'vip_ticket', 'directors_cut', 'low_budget']) {
    run = acquireItem(run, ITEMS.find(item => item.id === id));
  }
  run = resolveRound(run, true, 500, undefined, { mode, roundNumber: 18 });
  run = resolveRound(run, false, 500, undefined, { mode, roundNumber: 19, outcome: 'skip' });
  const snapshot = structuredClone(run);
  const fight = createBossBattle(DAVEL, 20, run);
  assert.deepEqual(fight.battle.effects, []);
  assert.equal(fight.battle.playerMaxHp, 100);
  assert.equal(fight.config.questionMs, 10000);
  assert.equal(answer(fight, 'skip'), 20);
  assert.equal(answer(fight, 'mistake'), 20);
  const next = win(fight);
  assert.deepEqual(run, snapshot);
  assert.equal(next.inventory, run.inventory);
  assert.equal(next.score, run.score + 50000);
  assert.equal(roundDurationMs(next.inventory), 20000);
  const ordinary = resolveRound(next, true, 500, undefined, { mode, roundNumber: 21 });
  assert.equal(ordinary.earned, resolveRound(run, true, 500, undefined, { mode, roundNumber: 20 }).earned);
  assert.equal(ordinary.health, next.health - 7);
  assert.equal(ordinary.inventory.progress.film_camera.answers, 2);
});

test('scoped hooks can change starting HP, block hits, heal and extend the fight beyond nine questions', () => {
  const events = [];
  const item = { id: 'test', bossEffects: {
    start(b, data, count, id) {
      b.playerMaxHp += 10;
      b.playerHp += 10;
      b.charges[id] = count;
      data.openingDamage = 10;
    },
    beforeBossDamage(b, hit) { if (b.playerHp < 110) hit.amount += 10; },
    beforePlayerDamage(b, hit, count, id) {
      if (b.charges[id]) { b.charges[id]--; hit.blocked = true; }
      else hit.amount /= 2;
    },
    mistake(b) { b.modifiers.misses = b.wrong; },
    correct(b) { b.playerHp += 5; },
    victory() { events.push('won'); },
    end() { events.push('end'); }
  } };
  const fight = createBossBattle(DAVEL, 20, createRun(), [{ item, count: 1 }]);
  assert.equal(fight.battle.bossHp, 90);
  assert.equal(answer(fight, 'skip'), 0);
  for (let i = 0; i < 6; i++) assert.equal(answer(fight, 'mistake'), 10);
  for (let i = 0; i < 3; i++) assert.equal(answer(fight), 30);
  assert.equal(fight.battle.modifiers.misses, 7);
  assert.equal(fight.battle.playerHp, 65);
  assert.equal(fight.battle.question, 10);
  assert.deepEqual(events, ['won', 'end']);
});

test('questions consume the same unique film sequence as rounds 1–19 and 21', async t => {
  const abort = new AbortController();
  t.after(() => abort.abort());
  const movies = Array.from({ length: 25 }, (_, id) => ({
    kinopoiskId: id, title: 'Film ' + id, frames: [String(id)]
  }));
  const source = createEndlessRoundSource([...movies, movies[0]], abort.signal, async url => ({ url }));
  const ids = new Set();
  let run = createRun();
  for (let n = 1; n <= 21; n++) {
    const { boss } = planRound(run, mode, n);
    const fight = boss && createBossBattle(boss, n, run);
    do {
      const movie = await source.nextRound();
      assert.ok(movie.acceptsAnswer(movie.title.toUpperCase()));
      ids.add(movie.kinopoiskId);
      if (fight) answer(fight);
    } while (fight && !fight.reward);
    if (fight) run = fight.reward.state;
  }
  assert.equal(ids.size, 25);
});

function replay(lastRound) {
  const history = createRunHistory(BOSS_HISTORY_VERSION);
  let run = createRun();
  for (let roundNumber = 1; roundNumber <= lastRound; roundNumber++) {
    const { boss, reward } = planRound(run, mode, roundNumber);
    if (boss) {
      const fight = createBossBattle(boss, roundNumber, run);
      if (roundNumber === lastRound) {
        for (const outcome of ['mistake', 'timeout', 'skip', 'mistake', 'timeout']) answer(fight, outcome);
        assert.equal(fight.battle.status, 'lost');
        assert.equal(fight.battle.playerHp, 0);
        assert.equal(fight.reward, undefined);
        assert.equal(fight.beginQuestion(), false);
        assert.equal(run.health, 100);
      } else run = win(fight);
      history.recordBoss(fight);
    } else {
      if (reward) run = acquireItem(run, ITEMS.find(item => item.id === 'directors_cut'));
      run = resolveRound(run, true, 500, undefined, { mode, roundNumber });
      history.record('correct', 500, reward ? 'directors_cut' : undefined);
    }
  }
  return { ...history.result(), anonymous: true, id: 'd'.repeat(32), mode: mode.id,
    completedRounds: lastRound, health: 0, score: run.score };
}

test('a defeat saves one main round, and replay checks victory, timing, item drops and the terminal answer', () => {
  const result = replay(40);
  const { roundHistory, items } = result;
  assert.equal(result.score, 38 * 5000 + 50000);
  assert.equal(items.length, 19);
  assert.equal(validateResult(result).completedRounds, 40);
  assert.deepEqual(validateResult({ ...result, items: undefined }).items, items);
  assert.throws(() => validateResult({ ...result, score: result.score + 50000 }));
  assert.throws(() => validateResult({ ...result, items: [...items, 'oscar'] }));
  assert.throws(() => validateResult({ ...result, historyVersion: undefined }));
  assert.throws(() => validateResult({ ...result, roundHistory: undefined }));
  const reject = (i, row) => assert.throws(() => validateResult({ ...result, roundHistory: roundHistory.with(i, row) }));
  const [kind, id, questions] = roundHistory[19];
  reject(18, roundHistory[19]);
  reject(19, ['correct', 0]);
  reject(19, [kind, 'unknown', questions]);
  reject(19, [kind, id, questions.slice(1)]);
  reject(19, [kind, id, [...questions, ['correct', 0]]]);
  reject(19, [kind, id, questions.with(0, ['correct', 10000])]);
  reject(19, [kind, id, questions.with(0, ['timeout', 9999])]);
  reject(19, [kind, id, questions.with(0, ['correct', 0, 'oscar'])]);
  reject(19, roundHistory[39]);
  reject(20, ['correct', 500, 'oscar']);
  reject(39, roundHistory[19]);
  assert.equal(validateResult(replay(20)).score, 19 * 5000);
});

test('server uses healed main HP when checking an ordinary defeat after victory', () => {
  const history = createRunHistory(BOSS_HISTORY_VERSION);
  for (let n = 1; n <= 19; n++) {
    history.record(n <= 17 ? 'correct' : 'mistake', 500, n % 2 ? 'directors_cut' : undefined);
  }
  const fight = createBossBattle(DAVEL, 20, { ...createRun(), health: 60 });
  answer(fight, 'mistake');
  answer(fight, 'skip');
  assert.equal(win(fight).health, 80);
  history.recordBoss(fight);
  const result = completedRounds => ({
    ...history.result(), anonymous: true, id: 'a'.repeat(32), mode: mode.id,
    completedRounds, health: 0, score: 17 * 5000 + 50000
  });
  history.record('mistake', 500);
  history.record('mistake', 500);
  history.record('mistake', 500, 'directors_cut');
  assert.throws(() => validateResult(result(23)), /история/);
  history.record('mistake', 500);
  assert.equal(validateResult(result(24)).completedRounds, 24);
});

test('long histories fit the API budget and never count boss questions as pickups', () => {
  const history = createRunHistory(BOSS_HISTORY_VERSION);
  const elapsed = 0.00012345678901234567;
  const fight = createBossBattle(DAVEL, 20, createRun());
  for (let i = 0; i < 9; i++) {
    fight.beginQuestion();
    fight.answer(i < 4 ? 'mistake' : 'correct', elapsed);
  }
  for (let i = 1; i <= MAX_RECORDED_ROUNDS; i++) {
    if (i % 20 === 0) history.recordBoss(fight);
    else history.record('correct', elapsed, i % 2 ? 'race_against_time' : undefined);
  }
  const { items, ...body } = history.result();
  assert.ok(Buffer.byteLength(JSON.stringify(body)) < RESULT_BODY_LIMIT - 1024);
  history.recordBoss(fight);
  assert.deepEqual(history.result(), { items });
});
