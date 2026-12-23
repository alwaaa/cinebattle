import { ITEMS } from './items.js';

export function createInventory() {
  return { counts: {}, streakBonusHundredths: 0 };
}

export function acquireItem(state, { id, effects }) {
  const { inventory } = state;
  const maxHealth = state.maxHealth + (effects.maxHealthAdd ?? 0);
  const health = Math.min(maxHealth, Math.ceil(state.health * (effects.healthFactor ?? 1)) +
    (effects.heal ?? 0) + (effects.maxHealthAdd ?? 0));
  if (effects.heal) return { ...state, health };
  const count = (inventory.counts[id] ?? 0) + (effects.shield ?? 1);
  return {
    ...state, health, maxHealth,
    inventory: { ...inventory, counts: { ...inventory.counts, [id]: count } }
  };
}

export function inventoryEntries(inventory) {
  return ITEMS.flatMap(item => {
    const count = inventory.counts[item.id];
    return count ? [{ item, count }] : [];
  });
}

export function itemModifiers(inventory, health, elapsedMs = Infinity) {
  const modifiers = {
    permanentScore: 1,
    streakScore: inventory.streakBonusHundredths / 100,
    fastScore: 1,
    lowHealthScore: 1,
    otherScore: 1,
    timeAddMs: 0,
    timeFactor: 1
  };
  for (const { item: { effects }, count } of inventoryEntries(inventory)) {
    modifiers.permanentScore += (effects.scoreAdd ?? 0) * count;
    modifiers.otherScore += (effects.scorePercent ?? 0) * count;
    modifiers.timeAddMs += (effects.timeAddMs ?? 0) * count;
    modifiers.timeFactor *= (effects.timeFactor ?? 1) ** count;
    if (elapsedMs < effects.thresholdMs) modifiers.fastScore += effects.fastScore * count;
    if (health <= effects.thresholdHealth) modifiers.lowHealthScore += effects.lowHealthScore * count;
  }
  return modifiers;
}

export function recordCorrectAnswer(inventory) {
  let bonus = inventory.streakBonusHundredths;
  for (const { item: { effects }, count } of inventoryEntries(inventory)) {
    bonus += (effects.streakScoreHundredths ?? 0) * count;
  }
  return { ...inventory, streakBonusHundredths: bonus };
}

export function recordMistake(inventory) {
  const shield = inventoryEntries(inventory).find(({ item }) => item.effects.shield);
  const counts = { ...inventory.counts };
  if (shield) {
    counts[shield.item.id] -= 1;
    if (counts[shield.item.id] === 0) delete counts[shield.item.id];
  }
  return { inventory: { counts, streakBonusHundredths: 0 }, protected: Boolean(shield) };
}
