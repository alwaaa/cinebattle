import { eligibleItems, ITEMS } from './src/items.js';
import { acquireItem, createInventory, roundModifiers, scoreModifiers, recordCorrectAnswer, recordMistake } from './src/inventory.js';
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

export function rewardChoices(state, context = {}) {
  return shuffled(eligibleItems(state.health, state.maxHealth, { ...context, state })).slice(0, RULES.rewardChoices);
}

export function maxRunHealth({ rounds, rewardEvery } = CLASSIC_MODE) {
  const rewardCount = Math.ceil(rounds / rewardEvery);
  return RULES.maxHealth + rewardCount * Math.max(...ITEMS.map(({ effects }) => effects.maxHealthAdd ?? 0));
}

export function maxRunScore(mode = CLASSIC_MODE) {
  const { rounds, rewardEvery } = mode;
  const scoringItems = ITEMS.filter(({ effects }) => effects.scoreAdd || effects.scorePercent ||
    effects.fastScore || effects.lowHealthScore || effects.streakScoreHundredths);

  function bestFrom(round, state) {
    if (round === rounds) return state.score;
    const playPair = next => {
      const end = Math.min(round + rewardEvery, rounds);
      for (let i = round; i < end; i++) next = resolveRound(next, true, 0, undefined, { roundNumber: i + 1, mode });
      return bestFrom(end, next);
    };
    // At 0 ms all speed bonuses apply. Scoring as if HP were always zero
    // includes every low-HP bonus, and correct answers never reset the streak.
    // Replacing a non-scoring pick with a scoring pick can only raise this bound.
    return Math.max(...scoringItems.map(item => playPair(acquireItem(state, item, { roundNumber: round + 1, mode }))));
  }

  return bestFrom(0, { score: 0, correct: 0, health: 0, maxHealth: RULES.maxHealth, inventory: createInventory() });
}

export function roundDurationMs(inventory, context = {}) {
  if (!inventory) return RULES.roundMs;
  const { timeAddMs, timeFactor } = roundModifiers(inventory, context);
  const durationMs = Math.max(1, (RULES.roundMs + timeAddMs) * timeFactor);
  return durationMs + inventory.nextRoundTimeBonusMs;
}
export function pointsForElapsed(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs >= RULES.roundMs) return 0;
  if (elapsedMs <= 1500) return RULES.maxPoints;
  // 5000 points at 1.5 seconds elapsed; 1 at 14.85 seconds elapsed.
  return Math.max(1, Math.round(1 + 4999 * (14850 - elapsedMs) / 13350));
}
export function resolveRound(state, correct, elapsedMs, durationMs, context = {}) {
  const eventContext = { ...context, state, elapsedMs };
  if (durationMs === undefined) durationMs = roundDurationMs(state.inventory, eventContext);
  const valid = Boolean(correct && Number.isFinite(elapsedMs) && elapsedMs < durationMs);
  eventContext.outcome = valid ? 'correct' : elapsedMs >= durationMs ? 'timeout' : context.outcome === 'skip' ? 'skip' : 'mistake';
  if (!valid) return { ...skipRound(state, eventContext), earned: 0, valid };
  // Extra time keeps the existing minimum reward after the original time limit.
  const baseScore = elapsedMs < RULES.roundMs ? pointsForElapsed(elapsedMs) : 1;
  const { inventory } = state;
  let earned = baseScore;
  let next = state;
  if (inventory) {
    const mods = scoreModifiers(inventory, state.health, elapsedMs, eventContext);
    const additiveHundredths = Math.round((mods.permanentScore + mods.streakScore) * 100);
    earned = Math.round(baseScore * additiveHundredths *
      mods.fastScore * mods.lowHealthScore * mods.otherScore / 100);
    const answer = recordCorrectAnswer(inventory, { ...eventContext, earned });
    const health = answer.heal ? Math.min(state.maxHealth, state.health + answer.heal) : state.health;
    next = { ...state, health, inventory: answer.inventory };
  }
  return { ...next, score: state.score + earned, correct: state.correct + 1, earned, valid };
}
export function skipRound(state, context = {}) {
  const mistake = state.inventory && recordMistake(state.inventory, { outcome: 'skip', ...context, state, baseDamage: RULES.penalty });
  const health = mistake ? mistake.health : Math.max(0, state.health - RULES.penalty);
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
