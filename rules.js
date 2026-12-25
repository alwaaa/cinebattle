import { eligibleItems, ITEMS } from './src/items.js';
import { acquireItem, createInventory, itemModifiers, recordCorrectAnswer, recordMistake } from './src/inventory.js';
import { CLASSIC_MODE } from './src/classic-mode.js';
export { normalize, matchesMovie } from './src/answer-validation.js';

export const RULES = Object.freeze({
  rounds: CLASSIC_MODE.rounds, roundMs: 15000, maxHealth: 100, penalty: 20, maxPoints: 5000,
  rewardEvery: CLASSIC_MODE.rewardEvery, rewardChoices: 3
});

export function isRewardRound(completedRounds, totalRounds = RULES.rounds, rewardEvery = RULES.rewardEvery) {
  return completedRounds < totalRounds && completedRounds % rewardEvery === 0;
}

export function isRunFinished(health, completedRounds, mode = CLASSIC_MODE) {
  return health === 0 || completedRounds >= mode.rounds;
}

export function rewardChoices(state) {
  return shuffled(eligibleItems(state.health, state.maxHealth)).slice(0, RULES.rewardChoices);
}

export function maxRunHealth({ rounds, rewardEvery } = CLASSIC_MODE) {
  const rewardCount = Math.ceil(rounds / rewardEvery);
  return RULES.maxHealth + rewardCount * Math.max(...ITEMS.map(({ effects }) => effects.maxHealthAdd ?? 0));
}

export function maxRunScore({ rounds, rewardEvery } = CLASSIC_MODE) {
  const scoringItems = ITEMS.filter(({ effects }) => effects.scoreAdd || effects.scorePercent ||
    effects.fastScore || effects.lowHealthScore || effects.streakScoreHundredths);

  function bestFrom(round, state) {
    if (round === rounds) return state.score;
    const playPair = next => {
      const end = Math.min(round + rewardEvery, rounds);
      for (let i = round; i < end; i++) next = resolveRound(next, true, 0);
      return bestFrom(end, next);
    };
    // At 0 ms all speed bonuses apply. Scoring as if HP were always zero
    // includes every low-HP bonus, and correct answers never reset the streak.
    // Replacing a non-scoring pick with a scoring pick can only raise this bound.
    return Math.max(...scoringItems.map(item => playPair(acquireItem(state, item))));
  }

  return bestFrom(0, { score: 0, correct: 0, health: 0, maxHealth: RULES.maxHealth, inventory: createInventory() });
}

export function roundDurationMs(inventory) {
  if (!inventory) return RULES.roundMs;
  const { timeAddMs, timeFactor } = itemModifiers(inventory);
  const durationMs = Math.max(1, (RULES.roundMs + timeAddMs) * timeFactor);
  return durationMs + inventory.nextRoundTimeBonusMs;
}
export function pointsForElapsed(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs >= RULES.roundMs) return 0;
  if (elapsedMs <= 1500) return RULES.maxPoints;
  // 5000 points at 1.5 seconds elapsed; 1 at 14.85 seconds elapsed.
  return Math.max(1, Math.round(1 + 4999 * (14850 - elapsedMs) / 13350));
}
export function resolveRound(state, correct, elapsedMs, durationMs = roundDurationMs(state.inventory)) {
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
    const answer = recordCorrectAnswer(inventory);
    const health = answer.heal ? Math.min(state.maxHealth, state.health + answer.heal) : state.health;
    next = { ...state, health, inventory: answer.inventory };
  }
  return { ...next, score: state.score + earned, correct: state.correct + 1, earned, valid };
}
export function skipRound(state) {
  const mistake = state.inventory && recordMistake(state.inventory);
  const damage = RULES.penalty * (mistake?.damageFactor ?? 1);
  const health = mistake?.protected ? state.health : Math.max(0, state.health - damage);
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
