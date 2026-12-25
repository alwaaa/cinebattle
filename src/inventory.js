import { ITEMS } from './items.js';

export function createInventory() {
  return { counts: {}, streakBonusHundredths: 0, healingStreak: 0, nextRoundTimeBonusMs: 0 };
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
  let streakBonusHundredths = inventory.streakBonusHundredths;
  let streakHeal = 0;
  for (const { item: { effects }, count } of inventoryEntries(inventory)) {
    streakBonusHundredths += (effects.streakScoreHundredths ?? 0) * count;
    streakHeal += (effects.streakHeal ?? 0) * count;
  }
  const healingStreak = streakHeal ? (inventory.healingStreak + 1) % 3 : 0;
  return {
    inventory: { ...inventory, streakBonusHundredths, healingStreak, nextRoundTimeBonusMs: 0 },
    heal: healingStreak === 0 ? streakHeal : 0
  };
}

export function recordMistake(inventory) {
  let protectedByShield = false;
  let nextRoundTimeBonusMs = 0;
  let damageFactor = 1;
  const counts = { ...inventory.counts };
  for (const { item: { id, effects }, count } of inventoryEntries(inventory)) {
    nextRoundTimeBonusMs += (effects.mistakeTimeAddMs ?? 0) * count;
    damageFactor += (effects.mistakeDamageAdd ?? 0) * count;
    if (effects.shield && !protectedByShield) {
      protectedByShield = true;
      if (count === 1) delete counts[id];
      else counts[id] -= 1;
    }
  }
  return {
    inventory: { ...createInventory(), counts, nextRoundTimeBonusMs },
    protected: protectedByShield,
    damageFactor
  };
}
