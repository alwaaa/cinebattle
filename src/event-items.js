import { acquireItem, inventoryEntries } from './inventory.js';
import { eligibleItems, itemCharges } from './items.js';
import { shuffled } from '../rules.js';

export function inventorySize(inventory) {
  return inventoryEntries(inventory).reduce((total, { item, count }) =>
    total + Math.ceil(count / (itemCharges(item.effects) || 1)), 0);
}

export function removableItems(state) {
  const { inventory } = state;
  return inventoryEntries(inventory).flatMap(({ item, count }) => {
    const { effects, id } = item;
    if (effects.instant || itemCharges(effects) || state.maxHealth - (effects.maxHealthAdd ?? 0) < 10) return [];
    if (!effects.streakScoreHundredths && !effects.mistakeTimeAddMs) return [{ item, count, key: id }];
    // Group interchangeable copies, but let the player choose which active bonus to lose.
    const groups = new Map();
    for (let i = count - 1; i >= 0; i--) {
      const bonus = effects.streakScoreHundredths ? inventory.progress?.[id]?.[i] ?? 0
        : i * effects.mistakeTimeAddMs < inventory.nextRoundTimeBonusMs ? effects.mistakeTimeAddMs : 0;
      if (!groups.has(bonus)) groups.set(bonus, { item, count: 0, key: i === count - 1 ? id : id + ':' + i, copy: i, bonus });
      groups.get(bonus).count++;
    }
    return [...groups.values()];
  });
}

// Preview on a new snapshot. Only the completed cut or exchange is committed.
export function withoutItem(state, key) {
  const entry = removableItems(state).find(entry => entry.key === key);
  if (!entry) return null;
  const { item: { effects, id }, copy, bonus } = entry;
  const count = state.inventory.counts[id];
  const inventory = { ...state.inventory, counts: { ...state.inventory.counts } };
  if (count === 1) delete inventory.counts[id];
  else inventory.counts[id]--;
  if (inventory.progress?.[id]) {
    inventory.progress = { ...inventory.progress };
    if (effects.streakScoreHundredths) {
      inventory.streakBonusHundredths -= bonus;
      inventory.progress[id] = inventory.progress[id].toSpliced(copy, 1);
    }
    if (count === 1) delete inventory.progress[id];
  }
  if (effects.streakHeal && count === 1) inventory.healingStreak = 0;
  if (effects.mistakeTimeAddMs) {
    inventory.nextRoundTimeBonusMs -= bonus;
  }
  const maxHealth = state.maxHealth - (effects.maxHealthAdd ?? 0);
  return { ...state, inventory, maxHealth, health: Math.min(maxHealth, state.health) };
}

function pool(state, context) {
  return eligibleItems(state.health, state.maxHealth, { ...context, state });
}

export function safeGifts(state, context) {
  return pool(state, context).filter(({ effects: e }) =>
    !e.healthFactor && !e.correctDamage && !e.mistakeDamageAdd && !e.baseScorePenaltyHundredths &&
    !(e.timeFactor < 1) && !(e.scoreFactor < 1));
}

export function giveGifts(state, context, random) {
  const items = [];
  for (let i = 0; i < 2; i++) {
    const eligible = safeGifts(state, context);
    if (!eligible.length) break;
    const item = eligible[Math.floor(random() * eligible.length)];
    const next = acquireItem(state, item, context);
    if (next === state) break;
    items.push(item);
    state = next;
  }
  return { state, items };
}

export function itemOffer(state, context, random, removalKey) {
  const preview = removalKey === undefined ? state : withoutItem(state, removalKey);
  if (!preview) return [];
  const removedId = removalKey?.split(':')[0];
  const eligible = pool(preview, context).filter(item => item.id !== removedId);
  return shuffled(eligible, random).slice(0, removedId === undefined ? 5 : 3);
}
