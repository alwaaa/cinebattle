import { eligibleItems, ITEMS } from './src/items.js';
import { itemModifiers, recordCorrectAnswer, recordMistake } from './src/inventory.js';

export const RULES = Object.freeze({
  rounds: 10, roundMs: 15000, maxHealth: 100, penalty: 20, maxPoints: 5000,
  rewardEvery: 2, rewardChoices: 3
});

export function isRewardRound(completedRounds, totalRounds = RULES.rounds) {
  return completedRounds < totalRounds && completedRounds % RULES.rewardEvery === 0;
}

export function rewardChoices(state) {
  return shuffled(eligibleItems(state.health, state.maxHealth)).slice(0, RULES.rewardChoices);
}

export function maxRunHealth() {
  const rewardCount = Math.ceil(RULES.rounds / RULES.rewardEvery);
  return RULES.maxHealth + rewardCount * Math.max(...ITEMS.map(({ effects }) => effects.maxHealthAdd ?? 0));
}

export function roundDurationMs(inventory) {
  const { timeAddMs, timeFactor } = itemModifiers(inventory);
  return Math.max(1, (RULES.roundMs + timeAddMs) * timeFactor);
}
export function pointsForElapsed(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs >= RULES.roundMs) return 0;
  if (elapsedMs <= 1500) return RULES.maxPoints;
  // 5000 points at 1.5 seconds elapsed; 1 at 14.85 seconds elapsed.
  return Math.max(1, Math.round(1 + 4999 * (14850 - elapsedMs) / 13350));
}
export function normalize(value) {
  return String(value).normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
export function matchesMovie(value, movie) {
  const clean = normalize(value);
  return !!clean && [movie.title, ...movie.aliases].some(alias => {
    const expected = normalize(alias);
    return clean === expected || clean === expected + ' ' + movie.year;
  });
}
export function resolveRound(state, correct, elapsedMs, durationMs = RULES.roundMs) {
  const valid = Boolean(correct && Number.isFinite(elapsedMs) && elapsedMs < durationMs);
  if (!valid) return { ...skipRound(state), earned: 0, valid };
  // Extra time keeps the existing minimum reward after the original time limit.
  const baseScore = elapsedMs < RULES.roundMs ? pointsForElapsed(elapsedMs) : 1;
  const { inventory } = state;
  let earned = baseScore;
  let next = state;
  if (inventory) {
    const mods = itemModifiers(inventory, state.health, elapsedMs);
    const additiveHundredths = Math.round((mods.permanentScore + mods.streakScore) * 100);
    earned = Math.round(baseScore * additiveHundredths *
      mods.fastScore * mods.lowHealthScore * mods.otherScore / 100);
    next = { ...state, inventory: recordCorrectAnswer(inventory) };
  }
  return { ...next, score: state.score + earned, correct: state.correct + 1, earned, valid };
}
export function skipRound(state) {
  const mistake = state.inventory && recordMistake(state.inventory);
  const health = mistake?.protected ? state.health : Math.max(0, state.health - RULES.penalty);
  return mistake ? { ...state, health, inventory: mistake.inventory } : { ...state, health };
}
export function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
