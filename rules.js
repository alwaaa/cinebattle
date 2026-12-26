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
  if (rounds === Infinity) return Infinity;
  const strongestAdd = Math.max(...ITEMS.map(({ effects }) => effects.scoreAdd ?? 0));
  // With health relaxed, the strongest unconditional addition covers every
  // weaker addition, including the full-health and previous-fast bonuses.
  const scoringItems = ITEMS.filter(({ effects }) => effects.scoreAdd === strongestAdd ||
    effects.scorePercent || effects.fastScore || effects.lowHealthScore ||
    effects.streakScoreHundredths || effects.periodicScore || effects.previousFailureScore);
  const streakItem = scoringItems.find(({ effects }) => effects.streakScoreHundredths);
  const comebackItem = scoringItems.find(({ effects }) => effects.previousFailureScore);

  function bestFrom(round, state, afterCorrect, afterFailure) {
    if (round > rounds) return Math.max(afterCorrect, afterFailure);
    const end = Math.min(round + rewardEvery, rounds + 1);
    return Math.max(...scoringItems.map(item => {
      const next = acquireItem(state, item);
      let { inventory } = next;
      const streakPerRound = (inventory.counts[streakItem.id] ?? 0) * streakItem.effects.streakScoreHundredths;
      let correct = afterCorrect;
      let failure = afterFailure;
      for (let roundNumber = round; roundNumber < end; roundNumber++) {
        const context = { roundNumber, mode };
        const normal = scoreModifiers(inventory, 0, 0, context);
        const comeback = inventory.counts[comebackItem.id] && Number.isFinite(failure)
          ? scoreModifiers({ ...inventory, previousRound: { roundNumber: roundNumber - 1, outcome: 'mistake' } }, 0, 0, context)
          : normal;
        const nextCorrect = Math.max(correct + scoreFor(RULES.maxPoints, normal), failure + scoreFor(RULES.maxPoints, comeback));
        failure = Math.max(correct, failure);
        correct = nextCorrect;
        // Keep the all-correct streak as an upper bound even on paths with misses.
        if (streakPerRound) inventory = { ...inventory, streakBonusHundredths: inventory.streakBonusHundredths + streakPerRound };
      }
      return bestFrom(end, { ...next, inventory }, correct, failure);
    }));
  }

  return bestFrom(1, { health: 0, maxHealth: RULES.maxHealth, inventory: createInventory() }, 0, -Infinity);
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

function scoreFor(baseScore, mods) {
  const additiveHundredths = Math.round((mods.permanentScore + mods.streakScore) * 100);
  return Math.round(baseScore * additiveHundredths *
    mods.fastScore * mods.lowHealthScore * mods.otherScore * mods.scoreFactor / 100);
}

export function resolveRound(state, correct, elapsedMs, durationMs, context = {}) {
  const eventContext = { ...context, state, elapsedMs };
  if (durationMs === undefined) durationMs = roundDurationMs(state.inventory, eventContext);
  const valid = Boolean(correct && Number.isFinite(elapsedMs) && elapsedMs < durationMs);
  eventContext.outcome = valid ? 'correct' : elapsedMs >= durationMs ? 'timeout' : context.outcome === 'skip' ? 'skip' : 'mistake';
  if (!valid) {
    const { state: next, damageFeedback } = resolveMistake(state, eventContext);
    return { ...next, earned: 0, valid, ...(damageFeedback && { damageFeedback }) };
  }
  // Extra time keeps the existing minimum reward after the original time limit.
  const baseScore = elapsedMs < RULES.roundMs ? pointsForElapsed(elapsedMs) : 1;
  const { inventory } = state;
  let earned = baseScore;
  let next = state;
  if (inventory) {
    const mods = scoreModifiers(inventory, state.health, elapsedMs, eventContext);
    earned = scoreFor(baseScore, mods);
    const answer = recordCorrectAnswer(inventory, { ...eventContext, earned });
    const health = answer.heal ? Math.min(state.maxHealth, state.health + answer.heal) : state.health;
    next = { ...state, health, inventory: answer.inventory };
  }
  return { ...next, score: state.score + earned, correct: state.correct + 1, earned, valid };
}
export function skipRound(state, context = {}) {
  return resolveMistake(state, { outcome: 'skip', ...context }).state;
}

function resolveMistake(state, context) {
  if (!state.inventory) return { state: { ...state, health: Math.max(0, state.health - RULES.penalty) } };
  const { inventory, health, protected: shielded, survived, reducedDamage } =
    recordMistake(state.inventory, { ...context, state, baseDamage: RULES.penalty });
  return { state: { ...state, health, inventory }, damageFeedback: { shielded, survived, reducedDamage } };
}
export function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
