import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_EVENTS, processItemEvent } from '../src/item-effects.js';
import { ITEMS } from '../src/items.js';
import { acquireItem, applyItemDamage, createInventory, itemModifiers, roundModifiers, scoreModifiers } from '../src/inventory.js';
import { maxRunHealth, maxRunScore, resolveRound, roundDurationMs, skipRound } from '../rules.js';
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
    permanentScore: 2, streakScore: 0, fastScore: 1, lowHealthScore: 1, otherScore: 1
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
  assert.equal(roundDurationMs(state.inventory, context), 19000);
  assert.equal(roundDurationMs(state.inventory, context), 19000);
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

test('classic server bounds remain the same for the existing thirteen items', () => {
  assert.equal(maxRunScore(CLASSIC_MODE), 455000);
  assert.equal(maxRunHealth(CLASSIC_MODE), 150);
});
