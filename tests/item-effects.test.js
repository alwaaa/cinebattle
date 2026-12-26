import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_EVENTS, processItemEvent } from '../src/item-effects.js';
import { eligibleItems, ITEMS } from '../src/items.js';
import { acquireItem, applyItemDamage, createInventory, itemModifiers, roundModifiers, scoreModifiers } from '../src/inventory.js';
import { isRunFinished, pointsForElapsed, resolveRound, roundDurationMs, skipRound } from '../rules.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';

const run = (health = 100) => ({ score: 0, health, maxHealth: 100, correct: 0, inventory: createInventory() });
const take = (state, ...ids) => ids.reduce((current, id) =>
  acquireItem(current, ITEMS.find(item => item.id === id)), state);

test('effects are routed only to their own event and catalog data is not mutated', () => {
  const item = Object.freeze({ id: 'test', effects: Object.freeze({ scoreAdd: 0.5, timeAddMs: 3000, streakHeal: 15 }) });
  const context = { entries: [{ item, count: 2 }], inventory: createInventory(), health: 100 };
  assert.deepEqual(processItemEvent(ITEM_EVENTS.ROUND_START, context), { timeAddMs: 6000, timeFactor: 1 });
  assert.deepEqual(processItemEvent(ITEM_EVENTS.SCORE, context), {
    permanentScore: 2, streakScore: 0, fastScore: 1, lowHealthScore: 1, otherScore: 1, scoreFactor: 1
  });
  assert.equal(processItemEvent(ITEM_EVENTS.CORRECT, context).inventory.healingStreak, 1);
  assert.equal(context.inventory.healingStreak, 0);
  assert.throws(() => processItemEvent('unknown', context), /Unknown item event/);
});

test('inventory queries are repeatable and do not consume pending time or shield charges', () => {
  const initial = take(run(70), 'second_take', 'second_take', 'large_cola', 'premiere', 'directors_cut');
  const state = skipRound(initial);
  const before = structuredClone(state);
  Object.freeze(state.inventory.counts);
  Object.freeze(state.inventory);
  Object.freeze(state);
  const context = { state, roundNumber: 2, mode: CLASSIC_MODE };
  assert.deepEqual(itemModifiers(state.inventory, state.health, 500, context), {
    ...scoreModifiers(state.inventory, state.health, 500, context), ...roundModifiers(state.inventory, context)
  });
  assert.equal(roundDurationMs(state.inventory, context), 17000);
  assert.equal(roundDurationMs(state.inventory, context), 17000);
  assert.equal(state.inventory.counts.second_take, 1);
  const result = resolveRound(state, false, 500, undefined, context);
  assert.equal(result.health, 70);
  assert.equal(result.inventory.counts.second_take, undefined);
  assert.deepEqual(state, before);
});

test('mistakes reset streaks without erasing unrelated persistent inventory state', () => {
  const state = take(run(70), 'perfect_take', 'directors_clapper', 'large_cola', 'second_take');
  const correct = resolveRound(state, true, 500);
  const stored = { ...correct, inventory: { ...correct.inventory, persistentCounter: 2 } };
  const next = resolveRound(stored, false, 500);
  assert.equal(next.inventory.streakBonusHundredths, 0);
  assert.equal(next.inventory.healingStreak, 0);
  assert.equal(next.inventory.nextRoundTimeBonusMs, 1000);
  assert.equal(next.inventory.persistentCounter, 2);
  assert.equal(next.health, 70);
  assert.equal(stored.inventory.counts.second_take, 1);
});

test('damage event applies mistake-specific modifiers only to damage from a mistake', () => {
  const state = take(run(), 'burning_ticket', 'second_take');
  const otherDamage = applyItemDamage(state.inventory, { state, baseDamage: 5, damageSource: 'other' });
  assert.equal(otherDamage.health, 95);
  assert.equal(otherDamage.damageFactor, 1);
  assert.equal(otherDamage.inventory.counts.second_take, 1);
  const mistake = applyItemDamage(state.inventory, { state, baseDamage: 20 });
  assert.equal(mistake.health, 100);
  assert.equal(mistake.damageFactor, 1.5);
  assert.equal(mistake.inventory.counts.second_take, undefined);
});

test('classic and endless resolve the same current effects for the same sequence of events', () => {
  const play = mode => {
    let state = take(run(80), 'premiere', 'perfect_take', 'directors_clapper', 'burning_ticket', 'large_cola', 'second_take');
    for (let i = 1; i <= 8; i++) {
      const context = { roundNumber: i, mode };
      state = resolveRound(state, i !== 4 && i !== 8, i === 6 ? 3000 : 500, undefined, context);
    }
    return state;
  };
  assert.deepEqual(play(CLASSIC_MODE), play(ENDLESS_MODE));
});

test('full house stacks with additive items and returns after healing to the VIP maximum', () => {
  const state = take(run(), 'vip_ticket', 'full_house', 'full_house', 'golden_ticket');
  assert.equal(resolveRound(state, true, 500).earned, 15000);
  const hurt = skipRound(state);
  assert.equal(resolveRound(hurt, true, 500).earned, 7500);
  assert.equal(resolveRound(take(hurt, 'popcorn'), true, 500).earned, 15000);
});

test('stunt double leaves 1 HP for each of the three failures and spends one charge per lethal hit', () => {
  const failures = [
    state => resolveRound(state, false, 500),
    state => resolveRound(state, false, 500, undefined, { outcome: 'skip' }),
    state => resolveRound(state, true, 15000)
  ];
  assert.equal(skipRound(take(run(21), 'stunt_double')).inventory.counts.stunt_double, 1);
  for (const fail of failures) {
    let state = take(run(20), 'stunt_double', 'stunt_double', 'second_take');
    state = fail(state);
    assert.equal(state.health, 20);
    assert.equal(state.damageFeedback.shielded, true);
    assert.equal(state.damageFeedback.survived, false);
    assert.equal(state.inventory.counts.stunt_double, 2);
    for (const charges of [1, undefined]) {
      state = fail(state);
      assert.equal(state.health, 1);
      assert.equal(state.damageFeedback.survived, true);
      assert.equal(state.inventory.counts.stunt_double, charges);
      for (const mode of [CLASSIC_MODE, ENDLESS_MODE]) assert.equal(isRunFinished(state.health, 4, mode), false);
    }
    assert.equal(fail(state).health, 0);
  }
});

test('post-credits stacks additively every fifth round in classic and endless, including after a miss', () => {
  for (const mode of [CLASSIC_MODE, ENDLESS_MODE]) {
    let state = take(run(), 'race_against_time');
    for (let roundNumber = 1; roundNumber <= Math.min(mode.rounds, 16); roundNumber++) {
      const context = { roundNumber, mode };
      if (roundNumber === 4) state = skipRound(state, context);
      else {
        state = resolveRound(state, true, 500, undefined, context);
        assert.equal(state.earned, [10, 15].includes(roundNumber) ? 17500 : 7500);
      }
      if (roundNumber === 5) state = take(state, 'post_credits', 'post_credits');
    }
    const pickedBeforeFifth = take(run(), 'post_credits');
    assert.equal(resolveRound(pickedBeforeFifth, true, 500, undefined, { roundNumber: 5, mode }).earned, 10000);
  }
});

test('energy drink stacks, heals strictly before three seconds, and changes full house only after scoring', () => {
  let state = take(run(90), 'energy_drink', 'energy_drink', 'full_house', 'premiere', 'directors_clapper');
  state = resolveRound(state, true, 3000);
  assert.equal(state.health, 90);
  assert.equal(state.earned, pointsForElapsed(3000));
  state = resolveRound(state, true, 2999);
  assert.equal(state.health, 100);
  assert.equal(state.earned, Math.round(pointsForElapsed(2999) * 1.5));
  assert.equal(resolveRound(state, true, 500).earned, 13125);
  state = resolveRound({ ...state, health: 70 }, true, 500);
  assert.equal(state.health, 95);
});

test('sequel reads only the immediately previous result, including after a reward', () => {
  const first = take(run(), 'sequel');
  assert.equal(resolveRound(first, true, 500).earned, 5000);
  let state = take(resolveRound(run(), true, 2999), 'sequel', 'sequel', 'golden_ticket');
  const before = structuredClone(state);
  for (let i = 0; i < 2; i++) assert.equal(scoreModifiers(state.inventory, state.health).permanentScore, 3);
  assert.deepEqual(state, before);
  assert.equal(resolveRound(state, true, 500).earned, 15000);
  state = resolveRound(state, true, 3000);
  assert.equal(state.earned, pointsForElapsed(3000) * 3);
  assert.equal(resolveRound(state, true, 500).earned, 7500);
  for (const fail of [state => resolveRound(state, false, 500), skipRound, state => resolveRound(state, true, 15000)]) {
    const failed = fail(resolveRound(state, true, 500));
    assert.equal(resolveRound(failed, true, 500).earned, 7500);
  }
  assert.equal(resolveRound(before, true, 500, undefined, { roundNumber: 3 }).earned, 7500);
});

test('low-budget cinema is unique and rounds final damage and score after the other modifiers', () => {
  const clean = run();
  assert.ok(eligibleItems(clean.health, clean.maxHealth, { state: clean }).some(item => item.id === 'low_budget'));
  const budget = take(clean, 'low_budget');
  assert.equal(take(budget, 'low_budget'), budget);
  assert.ok(!eligibleItems(budget.health, budget.maxHealth, { state: budget }).some(item => item.id === 'low_budget'));
  assert.equal(skipRound(budget).health, 90);
  const burning = take(budget, 'burning_ticket');
  assert.equal(skipRound(burning).health, 85);
  assert.equal(applyItemDamage(burning.inventory, { state: burning, baseDamage: 6 }).health, 95);
  const shielded = take(burning, 'second_take');
  assert.equal(skipRound(shielded).health, 100);
  const extended = take(burning, 'directors_cut');
  assert.equal(resolveRound(extended, true, 15999).earned, 2);
  const combined = take(burning, 'post_credits', 'race_against_time', 'premiere');
  assert.equal(resolveRound(combined, true, 500, undefined, { roundNumber: 5 }).earned, 28125);
});

test('hero return stacks with other percent bonuses after a failed round, even if acquired afterward', () => {
  const state = take(run(), 'hero_return', 'hero_return', 'post_credits', 'race_against_time');
  assert.equal(resolveRound(state, true, 500).earned, 7500);
  const failures = [
    state => resolveRound(state, false, 500, undefined, { roundNumber: 4 }),
    state => skipRound(state, { roundNumber: 4 }),
    state => resolveRound(state, true, 15000, undefined, { roundNumber: 4 })
  ];
  for (const fail of failures) {
    const protectedFailure = fail(take(run(), 'second_take'));
    assert.equal(protectedFailure.health, 100);
    const bought = take(protectedFailure, 'hero_return', 'hero_return', 'post_credits', 'race_against_time');
    const next = resolveRound(bought, true, 500);
    assert.equal(next.earned, 20000);
    assert.equal(resolveRound(next, true, 500).earned, 7500);
  }
  assert.equal(resolveRound(skipRound(skipRound(state)), true, 500).earned, 15000);
});
