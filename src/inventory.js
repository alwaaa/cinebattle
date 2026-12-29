import { ITEMS } from './items.js';
import { ITEM_EVENTS, processItemEvent } from './item-effects.js';

export function createInventory() {
  return { counts: {}, streakBonusHundredths: 0, healingStreak: 0, nextRoundTimeBonusMs: 0, previousRound: null };
}

export function acquireItem(state, item, context = {}) {
  const acquired = processItemEvent(ITEM_EVENTS.ACQUIRE, { ...context, state, item, entries: [{ item, count: 1 }] });
  if (acquired === state) return state;
  return processItemEvent(ITEM_EVENTS.REWARD_CHOSEN, {
    ...context, state: acquired, entries: inventoryEntries(state.inventory)
  });
}

export function inventoryEntries(inventory, scope = 'normal') {
  return ITEMS.flatMap(item => {
    if (item.scope !== scope && item.scope !== 'both') return [];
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
  const scope = context.permanentOnly ? { roundNumber: 0 } : context;
  const mods = dispatch(ITEM_EVENTS.SCORE, inventory, { ...scope, health, elapsedMs });
  mods.permanentScore = Math.max(0.25, mods.permanentScore + (context.state?.events?.scoreHundredths ?? 0) / 100);
  return mods;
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
  const { inventory: next, skipGuardId, streakGuardId } = dispatch(ITEM_EVENTS.MISTAKE, inventory, context);
  if (skipGuardId) return { inventory: next, health: context.state?.health, skipGuardId };
  return { ...applyItemDamage(next, { ...context, damageSource: 'mistake' }), streakGuardId };
}
