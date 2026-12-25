import { ITEMS } from './items.js';
import { ITEM_EVENTS, processItemEvent } from './item-effects.js';

export function createInventory() {
  return { counts: {}, streakBonusHundredths: 0, healingStreak: 0, nextRoundTimeBonusMs: 0, previousRound: null };
}

export function acquireItem(state, item, context = {}) {
  return processItemEvent(ITEM_EVENTS.ACQUIRE, { ...context, state, item, entries: [{ item, count: 1 }] });
}

export function inventoryEntries(inventory) {
  return ITEMS.flatMap(item => {
    const count = inventory.counts[item.id];
    return count ? [{ item, count }] : [];
  });
}

function dispatch(event, inventory, context) {
  const state = context.state && { ...context.state, inventory };
  const roundNumber = context.roundNumber ?? (inventory.previousRound?.roundNumber ?? 0) + 1;
  return processItemEvent(event, { ...context, roundNumber, state, inventory, entries: inventoryEntries(inventory) });
}

export function roundModifiers(inventory, context = {}) {
  return dispatch(ITEM_EVENTS.ROUND_START, inventory, context);
}

export function scoreModifiers(inventory, health, elapsedMs = Infinity, context = {}) {
  return dispatch(ITEM_EVENTS.SCORE, inventory, { ...context, health, elapsedMs });
}

export function itemModifiers(inventory, health, elapsedMs = Infinity, context = {}) {
  return { ...scoreModifiers(inventory, health, elapsedMs, context), ...roundModifiers(inventory, context) };
}

export function recordCorrectAnswer(inventory, context = {}) {
  return dispatch(ITEM_EVENTS.CORRECT, inventory, context);
}

export function applyItemDamage(inventory, context = {}) {
  return dispatch(ITEM_EVENTS.DAMAGE, inventory, { damageSource: 'mistake', ...context });
}

export function recordMistake(inventory, context = {}) {
  const next = dispatch(ITEM_EVENTS.MISTAKE, inventory, context);
  return applyItemDamage(next, { ...context, damageSource: 'mistake' });
}
