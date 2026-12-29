import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, isRunFinished, resolveRound, rewardChoices, roundDurationMs, skipRound } from '../rules.js';
import { ITEMS, eligibleItems } from '../src/items.js';
import { acquireItem, scoreModifiers } from '../src/inventory.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { createBossBattle } from '../src/boss-battle.js';
import { DAVEL } from '../src/boss-config.js';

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

test('combo pack heals for distinct held types up to 40 HP and never occupies an inventory slot', () => {
  const stocked = take(run(30), 'golden_ticket', 'golden_ticket', 'editing_scissors', 'editing_scissors');
  const healed = take(stocked, 'combo_pack');
  assert.equal(healed.health, 40);
  assert.deepEqual(healed.inventory.counts, stocked.inventory.counts);
  const spent = skipRound(skipRound(healed));
  assert.equal(take(spent, 'combo_pack').health, 45);
  const manyTypes = take(run(10), 'golden_ticket', 'editing_scissors', 'directors_cut', 'premiere', 'large_cola',
    'full_house', 'stunt_double', 'energy_drink', 'post_credits');
  assert.equal(take(manyTypes, 'combo_pack').health, 50);
  const vip = take(run(98), 'vip_ticket');
  assert.equal(take(vip, 'combo_pack').health, 110);
  const withPack = { ...stocked, inventory: { ...stocked.inventory, counts: { ...stocked.inventory.counts, combo_pack: 2 } } };
  assert.equal(take(withPack, 'combo_pack').health, 40);
});

test('stunt medkit heals a quarter of the missing HP rounded up, using the current maximum', () => {
  for (const [before, after] of [[10, 33], [20, 40], [50, 63], [80, 85], [81, 86], [99, 100]]) {
    const state = take(run(before), 'stunt_medkit');
    assert.equal(state.health, after);
    assert.deepEqual(state.inventory.counts, {});
  }
  const vip = take(run(51), 'vip_ticket');
  assert.equal(take(vip, 'stunt_medkit').health, 74);
  const pass = take(run(81), 'vip_ticket', 'season_pass');
  assert.equal(take(pass, 'stunt_medkit').health, 101);
});

test('all three healing rewards can appear at full HP, with an empty inventory and after pickup', t => {
  let draws = [];
  t.mock.method(Math, 'random', () => draws.shift() ?? 0.999);
  function offer(state, id) {
    const pool = eligible(state);
    const index = pool.indexOf(id);
    draws = index > 0 ? [...Array(pool.length - 1 - index).fill(0.999), 0] : [];
    const ids = rewardChoices(state).map(item => item.id);
    assert.equal(new Set(ids).size, 3);
    return ids;
  }
  for (const id of ['combo_pack', 'stunt_medkit', 'rewind']) {
    for (const state of [run(), run(40), take(run(), 'vip_ticket')]) {
      assert.ok(offer(state, id).includes(id));
    }
    let state = take(run(20), 'golden_ticket');
    for (let i = 0; i < 4; i++) {
      assert.ok(offer(state, id).includes(id));
      state = take(state, id);
    }
    assert.ok(offer(state, id).includes(id));
  }
  const full = take(run(), 'vip_ticket');
  for (const id of ['combo_pack', 'stunt_medkit']) {
    const picked = take(full, id);
    assert.equal(picked.health, 110);
    assert.deepEqual(picked.inventory.counts, { vip_ticket: 1 });
  }
  const empty = skipRound(take(run(50), 'editing_scissors'));
  assert.ok(offer(empty, 'combo_pack').includes('combo_pack'));
  assert.equal(take(empty, 'combo_pack').health, 50);
  assert.deepEqual(take(empty, 'combo_pack').inventory.counts, {});
});

test('three rewinds spend nine charges one at a time and disappear when exhausted', () => {
  let state = take(run(), 'vip_ticket', 'vip_ticket', 'rewind', 'rewind', 'rewind');
  for (let charges = 9; charges > 0; charges--) {
    assert.equal(state.inventory.counts.rewind, charges);
    const primed = mistake(state);
    assert.equal(primed.inventory.counts.rewind, charges);
    const healed = answer(primed);
    assert.equal(healed.health, primed.health + 10);
    assert.equal(healed.inventory.counts.rewind, charges > 1 ? charges - 1 : undefined);
    state = answer(healed);
    assert.equal(state.health, healed.health);
    assert.equal(state.inventory.counts.rewind, healed.inventory.counts.rewind);
  }
  const damaged = mistake(state);
  assert.equal(answer(damaged).health, damaged.health);
  const restocked = take(damaged, 'rewind');
  assert.equal(restocked.inventory.counts.rewind, 3);
  assert.equal(answer(restocked).health, damaged.health);
  const rearmed = take(mistake(take(restocked, 'stunt_medkit')), 'rewind');
  assert.equal(rearmed.inventory.counts.rewind, 6);
  assert.equal(answer(rearmed).health, rearmed.health + 10);
  assert.equal(answer(rearmed).inventory.counts.rewind, 5);
});

test('rewind triggers once after each kind of failure and resets on the next correct answer in both modes', () => {
  for (const mode of [CLASSIC_MODE, ENDLESS_MODE]) {
    const correct = state => resolveRound(state, true, 500, undefined, { mode });
    const state = take(run(80), 'rewind');
    const failures = [
      state => resolveRound(state, false, 500, undefined, { mode }),
      state => skipRound(state, { mode }),
      state => resolveRound(state, true, 15000, undefined, { mode })
    ];
    assert.equal(correct(state).health, 80);
    for (const fail of failures) {
      const failed = fail(state);
      assert.equal(correct(failed).health, 70);
      assert.equal(correct(failed).inventory.counts.rewind, 2);
      assert.equal(correct(correct(failed)).health, 70);
    }
    const repeated = failures.reduce((current, fail) => fail(current), state);
    assert.equal(correct(repeated).health, 30);
    assert.equal(correct(repeated).inventory.counts.rewind, 2);
    assert.equal(correct(take(failures[0](run(80)), 'rewind')).health, 60);
    const fresh = createRun();
    assert.ok(eligible(fresh).includes('rewind'));
    assert.equal(correct(take({ ...fresh, health: 50 }, 'rewind')).health, 50);
  }
});

test('rewind respects protections, stacks with other healing, and clears even at maximum HP', () => {
  const state = take(run(70), 'rewind', 'editing_scissors', 'second_take');
  const skipped = skipRound(state);
  assert.equal(answer(skipped).health, 70);
  assert.equal(answer(skipped).inventory.counts.rewind, 3);
  const shielded = mistake(skipped);
  assert.equal(answer(shielded).health, 70);
  assert.equal(answer(shielded).inventory.counts.rewind, 3);
  const damaged = mistake(take(shielded, 'stand_in'));
  assert.equal(damaged.damageFeedback.streakGuardId, 'stand_in');
  assert.equal(answer(damaged).health, 60);
  const protectedAgain = mistake(take(damaged, 'second_take'));
  assert.equal(answer(protectedAgain).health, 60);

  const guarded = mistake(take(run(6), 'rewind', 'stunt_double'));
  assert.equal(answer(take(guarded, 'energy_drink', 'blood_contract')).health, 8);
  const vip = mistake(take(run(), 'rewind', 'vip_ticket'));
  const nearlyFull = take(vip, 'stunt_medkit', 'stunt_medkit', 'stunt_medkit');
  assert.equal(nearlyFull.health, 102);
  assert.equal(answer(nearlyFull).health, 110);
  const full = take(nearlyFull, 'combo_pack');
  assert.equal(full.health, 110);
  const triggered = answer(full);
  assert.equal(triggered.inventory.counts.rewind, 2);
  assert.equal(answer({ ...triggered, health: 100 }).health, 100);
});

test('boss fights preserve pending rewind healing without triggering it on boss answers', () => {
  const stocked = take(run(80), 'rewind');
  for (const state of [stocked, mistake(stocked)]) {
    const fight = createBossBattle(DAVEL, 20, state);
    for (const outcome of ['mistake', 'correct', 'correct', 'correct', 'correct', 'correct']) {
      assert.ok(fight.beginQuestion());
      assert.ok(fight.answer(outcome, 500));
    }
    assert.equal(fight.battle.playerHp, 80);
    const after = fight.reward.state;
    assert.equal(after.health, state.health === 80 ? 90 : 80);
    assert.equal(after.inventory.counts.rewind, 3);
    assert.equal(answer(after).health, 90);
  }
});
