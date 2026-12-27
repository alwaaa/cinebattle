import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, isRunFinished, resolveRound, rewardChoices, roundDurationMs, skipRound } from '../rules.js';
import { ITEMS, eligibleItems } from '../src/items.js';
import { acquireItem, scoreModifiers } from '../src/inventory.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';

const run = (health = 100) => ({ ...createRun(), health });
const take = (state, ...ids) => ids.reduce((current, id) =>
  acquireItem(current, ITEMS.find(item => item.id === id)), state);
const answer = (state, elapsed = 500) => resolveRound(state, true, elapsed);
const mistake = state => resolveRound(state, false, 500);
const duration = state => roundDurationMs(state.inventory, { state });
const eligible = state => eligibleItems(state.health, state.maxHealth, { state }).map(item => item.id);

test('unique new rewards can only be chosen once and offer eligibility resets with a new run', () => {
  const ids = ['blood_contract', 'film_camera', 'oscar', 'last_screening', 'season_pass', 'word_of_mouth'];
  let state = run(50);
  for (const id of ids) {
    assert.ok(eligible(state).includes(id));
    state = take(state, id);
    assert.equal(state.inventory.counts[id], 1);
    assert.ok(!eligible(state).includes(id));
    assert.equal(take(state, id), state);
  }
  assert.ok(ids.every(id => eligible(run()).includes(id)));
});

test('scissors spend one charge per manual skip and preserve the three streaks without spending other protection', () => {
  let state = take(run(55), 'editing_scissors', 'editing_scissors', 'stand_in', 'second_take',
    'perfect_take', 'directors_clapper', 'oscar', 'large_cola');
  state = answer(answer(state));
  const before = state;
  for (const remaining of [1, undefined]) {
    state = resolveRound(state, false, 500, undefined, { outcome: 'skip' });
    assert.equal(state.health, 55);
    assert.equal(state.earned, 0);
    assert.equal(state.score, before.score);
    assert.equal(state.inventory.counts.editing_scissors, remaining);
    assert.equal(state.inventory.counts.stand_in, 1);
    assert.equal(state.inventory.counts.second_take, 1);
    assert.equal(state.inventory.streakBonusHundredths, 30);
    assert.equal(state.inventory.healingStreak, 2);
    assert.equal(state.inventory.progress.oscar.answers, 2);
    assert.equal(state.inventory.previousRound.outcome, 'skip');
    assert.equal(duration(state), 18000);
  }
  assert.ok(eligible(state).includes('editing_scissors'));
  assert.equal(take(state, 'editing_scissors').inventory.counts.editing_scissors, 1);
  assert.equal(before.inventory.counts.editing_scissors, 2);
  const unprotected = take(run(), 'editing_scissors');
  for (const loss of [mistake(unprotected), resolveRound(unprotected, false, 15000, undefined, { outcome: 'skip' })]) {
    assert.equal(loss.health, 80);
    assert.equal(loss.inventory.counts.editing_scissors, 1);
  }
});

test('stand-in spends one charge per failure, lets damage resolve and preserves clapper, perfect take and Oscar', () => {
  let state = take(run(65), 'stand_in', 'stand_in', 'perfect_take', 'directors_clapper', 'oscar',
    'second_take', 'burning_ticket');
  state = answer(answer(state));
  state = mistake(state);
  assert.equal(state.health, 65);
  assert.equal(state.inventory.counts.second_take, undefined);
  assert.equal(state.inventory.counts.stand_in, 1);
  state = resolveRound(state, true, 15000);
  assert.equal(state.health, 35);
  assert.equal(state.inventory.counts.stand_in, undefined);
  assert.equal(state.inventory.streakBonusHundredths, 30);
  assert.equal(state.inventory.progress.oscar.answers, 2);
  assert.equal(answer(state).health, 50);
  const failed = skipRound(state);
  assert.equal(failed.inventory.streakBonusHundredths, 0);
  assert.equal(failed.inventory.progress.oscar.answers, 0);
  assert.equal(eligible(failed).includes('stand_in'), true);
  assert.equal(take(failed, 'stand_in').inventory.counts.stand_in, 1);
});

test('blood contract scores from pre-answer HP and can kill on a correct answer without using a shield', () => {
  for (const mode of [CLASSIC_MODE, ENDLESS_MODE]) {
    const state = take(run(5), 'blood_contract', 'second_take', 'adrenaline', 'race_against_time', 'low_budget');
    const result = resolveRound(state, true, 500, undefined, { mode, roundNumber: 4 });
    assert.equal(result.earned, 19975);
    assert.equal(result.health, 0);
    assert.equal(result.correct, 1);
    assert.equal(result.inventory.counts.second_take, 1);
    assert.equal(isRunFinished(result.health, 4, mode), true);
  }
  const guarded = answer(take(run(4), 'blood_contract', 'stunt_double'));
  assert.equal(guarded.health, 1);
  assert.equal(guarded.damageFeedback.survived, true);
  assert.equal(guarded.inventory.counts.stunt_double, undefined);
});

test('same-answer healing can offset a lethal contract cost, including at the VIP health cap', () => {
  const state = take(run(8), 'blood_contract', 'energy_drink', 'directors_clapper', 'second_take');
  assert.equal(answer({ ...state, health: 4 }, 3000).health, 0);
  const first = answer(state);
  assert.equal(first.health, 5);
  const third = answer(answer(first), 3000);
  assert.equal(third.health, 10);
  assert.equal(third.inventory.counts.second_take, 1);
  const vip = take(run(), 'vip_ticket', 'blood_contract', 'energy_drink');
  assert.equal(answer(vip).health, 107);
  assert.equal(answer(take(vip, 'energy_drink')).health, 110);
  assert.equal(mistake(vip).health, 90);
});

test('camera triples every fourth correct answer since acquisition across mistakes, skips and timeouts', () => {
  let state = take(answer(answer(run())), 'film_camera', 'premiere', 'race_against_time', 'low_budget');
  const regular = resolveRound(state, true, 500, undefined, { mode: CLASSIC_MODE }).earned;
  assert.equal(regular, 8606);
  for (let i = 1; i <= 8; i++) {
    state = resolveRound(state, true, 500, undefined, { mode: ENDLESS_MODE });
    assert.equal(state.earned, i % 4 === 0 ? 25819 : regular);
    if (i === 1) state = mistake(state);
    if (i === 2) state = skipRound(state);
    if (i === 3) state = resolveRound(state, true, duration(state));
  }
  assert.equal(state.inventory.progress.film_camera.answers, 0);
});

test('Oscar counts only after pickup, applies its award on future answers, resets progress and caps at +2', () => {
  let state = take(answer(answer(run())), 'oscar');
  for (let i = 0; i < 4; i++) {
    state = answer(state);
    assert.equal(state.earned, 5000);
  }
  state = answer(answer(state));
  assert.equal(state.earned, 7500);
  assert.equal(state.inventory.progress.oscar.answers, 2);
  state = mistake(state);
  assert.deepEqual(state.inventory.progress.oscar, { answers: 0, bonusHundredths: 50 });
  for (let i = 0; i < 26; i++) state = answer(state);
  assert.equal(state.earned, 15000);
  assert.deepEqual(state.inventory.progress.oscar, { answers: 0, bonusHundredths: 200 });
  assert.equal(answer(mistake(state)).earned, 15000);
});

test('last screening checks the absolute 1–30 HP interval at round start', () => {
  const state = take(run(20), 'last_screening', 'vip_ticket');
  for (const [health, ms] of [[0, 15000], [1, 20000], [30, 20000], [31, 15000]]) {
    assert.equal(duration({ ...state, health }), ms);
  }
  assert.equal(answer(state, 19999).valid, true);
  assert.equal(answer(state, 20000).valid, false);
  const healed = take(state, 'popcorn');
  assert.equal(duration(healed), 15000);
  assert.equal(answer(healed, 15000).valid, false);
});

test('big popcorn is available at full HP, heals up to the VIP maximum and can be acquired twice', () => {
  let state = take(run(), 'vip_ticket', 'golden_ticket', 'race_against_time');
  assert.ok(eligible(state).includes('big_popcorn'));
  assert.ok(!eligible(state).includes('popcorn'));
  state = take(state, 'big_popcorn');
  assert.equal(state.health, 110);
  assert.equal(answer(state).earned, 8438);
  state = take({ ...state, health: 20 }, 'big_popcorn');
  assert.equal(state.health, 70);
  assert.equal(answer(state).earned, 6750);
  assert.equal(state.health, 70);
  assert.ok(!eligible(state).includes('big_popcorn'));
  assert.equal(take(state, 'big_popcorn'), state);
  assert.equal(state.inventory.counts.big_popcorn, undefined);
  assert.equal(state.inventory.baseScorePenaltyHundredths, 50);
  assert.equal(state.inventory.acquiredCounts.big_popcorn, 2);
  assert.equal(answer(mistake(state)).earned, 6750);
  assert.equal(answer(run()).earned, 5000);
});

test('big popcorn keeps appearing until acquired twice; unchosen offers do not count', t => {
  const item = ITEMS.find(item => item.id === 'big_popcorn');
  let draws = [];
  t.mock.method(Math, 'random', () => draws.shift() ?? 0.999);
  const offer = state => {
    const pool = eligibleItems(state.health, state.maxHealth, { state });
    const index = pool.indexOf(item);
    draws = index > 0 ? [...Array(pool.length - 1 - index).fill(0.999), 0] : [];
    return rewardChoices(state);
  };
  let state = run();
  for (let i = 0; i < 5; i++) assert.ok(offer(state).includes(item));
  state = take(state, 'big_popcorn');
  for (let i = 0; i < 5; i++) assert.ok(offer(state).includes(item));
  state = take(state, 'big_popcorn');
  assert.ok(!eligible(state).includes(item.id));
  assert.ok(!offer(state).includes(item));
  assert.ok(offer(createRun()).includes(item));
});

test('season pass heals only on later valid picks, after their effects and up to max HP', () => {
  let state = take(run(65), 'season_pass');
  assert.equal(state.health, 65);
  assert.equal(take(state, 'season_pass').health, 65);
  state = take(state, 'devils_deal');
  assert.equal(state.health, 38);
  state = take(state, 'popcorn', 'vip_ticket');
  assert.equal(state.health, 78);
  assert.equal(state.maxHealth, 110);
  assert.equal(take(state, 'big_popcorn').health, 110);
  assert.equal(take({ ...state, health: 108 }, 'golden_ticket').health, 110);
});

test('word of mouth counts itself and distinct held items, including charges only until depleted', () => {
  let state = take(run(50), 'word_of_mouth');
  const multiplier = state => scoreModifiers(state.inventory, state.health).permanentScore;
  assert.equal(multiplier(state), 1.15);
  state = take(state, 'editing_scissors', 'editing_scissors', 'stand_in', 'second_take');
  assert.equal(multiplier(state), 1.6);
  state = take(state, 'popcorn');
  assert.equal(multiplier(state), 1.6);
  state = take(state, 'big_popcorn');
  assert.equal(multiplier(state), 1.35);
  state = skipRound(state);
  assert.equal(multiplier(state), 1.35);
  state = skipRound(state);
  assert.equal(multiplier(state), 1.2);
  state = mistake(state);
  assert.equal(multiplier(state), 0.9);
  assert.equal(multiplier(run()), 1);
});

test('word of mouth caps its own additive bonus at +1.5', () => {
  const state = take(run(), 'word_of_mouth');
  for (const distinctItemCount of [10, 11, 30]) {
    assert.equal(scoreModifiers(state.inventory, state.health, 500, { distinctItemCount }).permanentScore, 2.5);
  }
  assert.equal(scoreModifiers(state.inventory, state.health, 500, { distinctItemCount: 9 }).permanentScore, 2.35);
});

test('perfect script stacks at full VIP health before time reductions, then cola adds time', () => {
  let state = take(run(), 'vip_ticket', 'perfect_script', 'perfect_script', 'directors_cut',
    'race_against_time', 'large_cola', 'second_take');
  assert.equal(duration(state), 17500);
  state = mistake(state);
  assert.equal(state.health, 110);
  assert.equal(duration(state), 20500);
  state = mistake(state);
  assert.equal(state.health, 90);
  assert.equal(duration(state), 14900);
  state = take(state, 'popcorn');
  assert.equal(duration(state), 20500);
  assert.equal(answer(state, 17000).valid, true);
});

test('new inventory progress, penalties, charges and conditional timers never carry to a new run', () => {
  const stocked = take(run(), 'big_popcorn', 'oscar', 'film_camera', 'editing_scissors', 'stand_in',
    'word_of_mouth', 'perfect_script');
  const state = answer(stocked);
  assert.equal(duration(state), 19000);
  assert.equal(state.inventory.progress.film_camera.answers, 1);
  assert.equal(state.inventory.progress.oscar.answers, 1);
  assert.equal(state.inventory.baseScorePenaltyHundredths, 25);
  const fresh = createRun();
  assert.deepEqual(fresh.inventory.counts, {});
  assert.equal(fresh.inventory.progress, undefined);
  assert.equal(fresh.inventory.baseScorePenaltyHundredths, undefined);
  assert.equal(fresh.inventory.acquiredCounts, undefined);
  assert.equal(duration(fresh), 15000);
  assert.equal(answer(fresh).earned, 5000);
  assert.equal(skipRound(fresh).health, 80);
});
