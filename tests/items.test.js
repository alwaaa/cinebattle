import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS } from '../src/items.js';
import { acquireItem, createInventory, inventoryEntries, itemModifiers } from '../src/inventory.js';
import { RULES, isRewardRound, maxRunHealth, pointsForElapsed, resolveRound, rewardChoices, roundDurationMs, skipRound } from '../rules.js';

function run(health = RULES.maxHealth) {
  return { score: 0, health, maxHealth: RULES.maxHealth, correct: 0, inventory: createInventory() };
}

function take(state, ...ids) {
  return ids.reduce((current, id) => acquireItem(current, ITEMS.find(item => item.id === id)), state);
}

test('starter and every other completed round yield a reward before the final round', () => {
  assert.deepEqual(Array.from({ length: 11 }, (_, i) => i).filter(i => isRewardRound(i)), [0, 2, 4, 6, 8]);
  assert.equal(isRewardRound(10, 12), true);
  assert.equal(isRewardRound(12, 12), false);
});

test('offers draw three unique eligible items and allow duplicates across offers', () => {
  assert.equal(ITEMS.length, 10);
  assert.equal(new Set(ITEMS.map(item => item.id)).size, 10);
  const state = take(run(), 'vip_ticket');
  for (let i = 0; i < 50; i++) {
    const ids = rewardChoices(state).map(item => item.id);
    assert.equal(new Set(ids).size, 3);
    assert.ok(!ids.includes('popcorn'));
  }
  // Keep the shuffle deterministic for this specific offer.
  const random = Math.random;
  Math.random = () => 0;
  try {
    const injured = take(run(70), 'directors_cut');
    const ids = rewardChoices(injured).map(item => item.id);
    assert.ok(ids.includes('popcorn'));
    assert.ok(ids.includes('directors_cut'));
  } finally {
    Math.random = random;
  }
});

test('popcorn heals immediately up to maximum, VIP stacks health, and both respect the new maximum', () => {
  const state = take(run(60), 'vip_ticket', 'vip_ticket', 'popcorn', 'popcorn', 'popcorn');
  assert.equal(state.health, 120);
  assert.equal(state.maxHealth, 120);
  assert.deepEqual(state.inventory.counts, { vip_ticket: 2 });
  assert.equal(maxRunHealth(), 150);
});

test('golden tickets stack; devil deals keep maximum health and shield charges and round health up', () => {
  const state = take(run(), 'second_take', 'devils_deal', 'devils_deal', 'devils_deal', 'golden_ticket', 'golden_ticket');
  assert.equal(state.health, 13);
  assert.equal(state.maxHealth, 100);
  assert.equal(itemModifiers(state.inventory, state.health).permanentScore, 6.5);
  assert.equal(state.inventory.counts.second_take, 1);
  assert.equal(take(run(1), 'devils_deal').health, 1);
});

test('wrong answers, timeouts and skips consume at most one shield and pay no points', () => {
  let state = take(run(), 'second_take', 'second_take');
  state = resolveRound(state, false, 500);
  assert.equal(state.health, 100);
  assert.equal(state.inventory.counts.second_take, 1);
  assert.equal(state.score, 0);
  state = resolveRound(state, true, RULES.roundMs);
  assert.equal(state.valid, false);
  assert.equal(state.health, 100);
  assert.deepEqual(inventoryEntries(state.inventory), []);
  assert.equal(skipRound(state).health, 80);
  assert.equal(skipRound(take(run(), 'second_take')).health, 100);
});

test('premiere uses elapsed time strictly below three seconds; adrenaline checks current HP', () => {
  let state = take(run(10), 'premiere', 'premiere', 'adrenaline', 'adrenaline');
  assert.equal(resolveRound(state, true, 2999).earned, pointsForElapsed(2999) * 6);
  assert.equal(resolveRound(state, true, 3000).earned, pointsForElapsed(3000) * 3);
  state = take(state, 'popcorn');
  assert.equal(resolveRound(state, true, 500).earned, 10000);
  state = skipRound(state);
  assert.equal(resolveRound(state, true, 500).earned, 30000);
});

test('perfect take applies only on the next answer, retains its bonus when stacked and resets on protected mistakes', () => {
  let state = resolveRound(run(), true, 500);
  state = take(state, 'perfect_take', 'second_take');
  state = resolveRound(state, true, 500);
  assert.equal(state.earned, 5000);
  assert.equal(state.inventory.streakBonusHundredths, 15);
  state = take(state, 'perfect_take');
  state = resolveRound(state, true, 500);
  assert.equal(state.earned, 5750);
  assert.equal(state.inventory.streakBonusHundredths, 45);
  state = resolveRound(state, false, 500);
  assert.equal(state.health, 100);
  assert.equal(state.inventory.streakBonusHundredths, 0);
  assert.equal(state.inventory.counts.perfect_take, 2);
  assert.equal(resolveRound(state, true, 500).earned, 5000);
});

test('duration takes the base plus bonus through successive reductions and governs timeout', () => {
  assert.equal(roundDurationMs(run().inventory), 15000);
  const directors = take(run(), 'directors_cut', 'directors_cut');
  const extended = roundDurationMs(directors.inventory);
  assert.equal(extended, 21000);
  assert.equal(resolveRound(directors, true, 15000, extended).earned, 1);
  const state = take(run(), 'directors_cut', 'race_against_time', 'race_against_time');
  const shortened = roundDurationMs(state.inventory);
  assert.ok(Math.abs(shortened - 8820) < 0.000001);
  assert.equal(roundDurationMs(state.inventory), shortened);
  assert.equal(resolveRound(state, true, shortened - 1, shortened).valid, true);
  assert.equal(resolveRound(state, true, shortened, shortened).valid, false);
});

test('score categories multiply, rounding occurs once and a new run restores baseline', () => {
  const fast = 500;
  assert.equal(resolveRound(take(run(20), 'golden_ticket', 'devils_deal', 'adrenaline'), true, fast).earned, 30000);
  assert.equal(resolveRound(take(run(40), 'devils_deal', 'devils_deal', 'adrenaline'), true, fast).earned, 40000);
  assert.equal(resolveRound(take(run(), 'premiere', 'premiere', 'race_against_time'), true, fast).earned, 15000);
  const extended = take(run(), 'directors_cut', 'golden_ticket');
  assert.equal(resolveRound(extended, true, 16000, roundDurationMs(extended.inventory)).earned, 2);
  const clean = run();
  assert.deepEqual(clean.inventory, { counts: {}, streakBonusHundredths: 0 });
  assert.equal(resolveRound(clean, true, fast).earned, 5000);
});
