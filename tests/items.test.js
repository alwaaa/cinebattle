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
  assert.equal(ITEMS.length, 33);
  assert.equal(new Set(ITEMS.map(item => item.id)).size, ITEMS.length);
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

    const repeatedItems = ['burning_ticket', 'large_cola', 'directors_clapper'];
    const stocked = take(run(70), ...repeatedItems);
    const draws = [...Array(ITEMS.length - 13).fill(0.999), 0, 1.5 / 12, 2.5 / 11];
    Math.random = () => draws.shift() ?? 0.999;
    assert.deepEqual(rewardChoices(stocked).map(item => item.id), repeatedItems);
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
  assert.equal(itemModifiers(state.inventory, state.health).permanentScore, 5.75);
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
  const single = take(run(), 'directors_cut');
  assert.equal(roundDurationMs(single.inventory), 17000);
  const directors = take(single, 'directors_cut');
  const extended = roundDurationMs(directors.inventory);
  assert.equal(extended, 19000);
  assert.equal(resolveRound(directors, true, 15000, extended).earned, 1);
  const state = take(run(), 'directors_cut', 'race_against_time', 'race_against_time');
  const shortened = roundDurationMs(state.inventory);
  assert.ok(Math.abs(shortened - 8330) < 0.000001);
  assert.equal(roundDurationMs(state.inventory), shortened);
  assert.equal(resolveRound(state, true, shortened - 1, shortened).valid, true);
  assert.equal(resolveRound(state, true, shortened, shortened).valid, false);
});

test('score categories multiply, rounding occurs once and a new run restores baseline', () => {
  const fast = 500;
  assert.equal(resolveRound(take(run(20), 'golden_ticket', 'devils_deal', 'adrenaline'), true, fast).earned, 27500);
  assert.equal(resolveRound(take(run(40), 'devils_deal', 'devils_deal', 'adrenaline'), true, fast).earned, 35000);
  assert.equal(resolveRound(take(run(), 'premiere', 'premiere', 'race_against_time'), true, fast).earned, 13500);
  const extended = take(run(), 'directors_cut', 'golden_ticket');
  assert.equal(resolveRound(extended, true, 15999, roundDurationMs(extended.inventory)).earned, 2);
  const clean = run();
  assert.deepEqual(clean.inventory, {
    counts: {}, streakBonusHundredths: 0, healingStreak: 0, nextRoundTimeBonusMs: 0, previousRound: null
  });
  assert.equal(resolveRound(clean, true, fast).earned, 5000);
  assert.equal(roundDurationMs(clean.inventory), 15000);
  assert.equal(skipRound(clean).health, 80);
});

test('clapper counts only answers after pickup, stacks healing mid-streak and caps HP at the VIP maximum', () => {
  const correct = state => resolveRound(state, true, 500);
  let state = take(correct(correct(run(50))), 'directors_clapper', 'vip_ticket');
  state = correct(correct(state));
  assert.equal(state.health, 60);
  state = correct(state);
  assert.equal(state.health, 75);

  state = correct(correct(state));
  assert.equal(state.health, 75);
  state = correct(take(state, 'directors_clapper'));
  assert.equal(state.health, 105);
  state = correct(correct(correct(state)));
  assert.equal(state.health, 110);
  assert.equal(state.inventory.healingStreak, 0);
});

test('each type of mistake resets the clapper streak even when a shield absorbs damage', () => {
  const correct = state => resolveRound(state, true, 500);
  const onStreak = correct(correct(take(run(60), 'directors_clapper', 'second_take')));
  for (const miss of [state => resolveRound(state, false, 500),
    state => resolveRound(state, true, roundDurationMs(state.inventory)), skipRound]) {
    let state = miss(onStreak);
    assert.equal(state.health, 60);
    assert.equal(state.inventory.healingStreak, 0);
    state = correct(correct(state));
    assert.equal(state.health, 60);
    assert.equal(correct(state).health, 75);
  }
});

test('clapper healing affects adrenaline from the next answer onwards', () => {
  const correct = state => resolveRound(state, true, 500);
  const state = correct(correct(correct(take(run(10), 'directors_clapper', 'adrenaline'))));
  assert.equal(state.earned, 10000);
  assert.equal(state.health, 25);
  assert.equal(correct(state).earned, 5000);
});

test('cola grants three seconds per held copy after every kind of mistake and keeps the existing score curve', () => {
  const initial = take(run(), 'large_cola', 'large_cola', 'burning_ticket', 'second_take');
  assert.equal(roundDurationMs(initial.inventory), 15000);
  for (const miss of [state => resolveRound(state, false, 500),
    state => resolveRound(state, true, roundDurationMs(state.inventory)), skipRound]) {
    const state = miss(initial);
    assert.equal(state.health, 100);
    assert.equal(roundDurationMs(state.inventory), 21000);
    assert.equal(roundDurationMs(miss(state).inventory), 21000);
    assert.equal(resolveRound(state, true, 8000).earned, pointsForElapsed(8000) * 2);
    const late = resolveRound(state, true, 20999);
    assert.equal(late.valid, true);
    assert.equal(late.earned, 2);
    assert.equal(roundDurationMs(late.inventory), 15000);
    assert.equal(resolveRound(state, true, 21000).valid, false);
  }
});

test('cola adds three seconds after other timer modifiers and queues it using copies held at the mistake', () => {
  const state = take(run(), 'large_cola', 'directors_cut', 'race_against_time');
  const normal = roundDurationMs(state.inventory);
  const afterSkip = take(skipRound(state), 'large_cola');
  assert.equal(roundDurationMs(afterSkip.inventory), normal + 3000);
  assert.equal(roundDurationMs(skipRound(afterSkip).inventory), normal + 6000);
  assert.equal(roundDurationMs(take(skipRound(run()), 'large_cola').inventory), 15000);
});

test('burning tickets stack additive score and base mistake damage while shields still absorb the full hit', () => {
  let state = run();
  for (const count of [1, 2, 3]) {
    state = take(state, 'burning_ticket');
    assert.equal(resolveRound(state, true, 500).earned, 5000 * (1 + count));
    const health = 100 - (20 + 10 * count);
    assert.equal(resolveRound(state, false, 500).health, health);
    assert.equal(resolveRound(state, true, RULES.roundMs).health, health);
    assert.equal(skipRound(state).health, health);
  }
  const shielded = skipRound(take(state, 'second_take'));
  assert.equal(shielded.health, 100);
  assert.equal(shielded.inventory.counts.second_take, undefined);
  assert.equal(skipRound(skipRound(shielded)).health, 0);

  const combined = take(state, 'devils_deal', 'golden_ticket', 'premiere', 'race_against_time');
  assert.equal(combined.health, 50);
  assert.equal(resolveRound(combined, true, 500).earned, 58219);
});
