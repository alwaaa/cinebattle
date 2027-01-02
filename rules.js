import { eligibleItems, ITEMS } from './src/items.js';
import { acquireItem, applyItemDamage, createInventory, roundModifiers, scoreModifiers, recordCorrectAnswer, recordMistake } from './src/inventory.js';
import { CLASSIC_MODE } from './src/classic-mode.js';
import { finishEventEffects, withEventTime } from './src/event-effects.js';
export { normalize, matchesMovie } from './src/answer-validation.js';

export const RULES = Object.freeze({
  rounds: CLASSIC_MODE.rounds, roundMs: 15000, maxHealth: 100, penalty: 20, maxPoints: 5000,
  rewardEvery: CLASSIC_MODE.rewardEvery, rewardChoices: 3, partialAnswerMultiplier: 0.5
});

export function createRun() {
  return { score: 0, health: RULES.maxHealth, maxHealth: RULES.maxHealth, correct: 0, partial: 0, inventory: createInventory(), events: {} };
}

export function isRewardRound(completedRounds, totalRounds = RULES.rounds, rewardEvery = RULES.rewardEvery) {
  return completedRounds < totalRounds && completedRounds % rewardEvery === 0;
}

export function isRunFinished(health, completedRounds, mode = CLASSIC_MODE) {
  return health === 0 || completedRounds >= mode.rounds;
}

export function rewardChoices(state, context = {}, random = Math.random) {
  return shuffled(eligibleItems(state.health, state.maxHealth, { ...context, state }), random).slice(0, RULES.rewardChoices);
}

export function maxRunHealth({ rounds, rewardEvery } = CLASSIC_MODE) {
  const rewardCount = Math.ceil(rounds / rewardEvery);
  return RULES.maxHealth + rewardCount * Math.max(...ITEMS.map(({ effects }) => effects.maxHealthAdd ?? 0));
}

let classicScoreBound;

export function maxRunScore(mode = CLASSIC_MODE) {
  if (mode === CLASSIC_MODE) return classicScoreBound ??= calculateScoreBound(mode);
  return calculateScoreBound(mode);
}

function calculateScoreBound(mode) {
  const { rounds, rewardEvery } = mode;
  if (rounds === Infinity) return Infinity;
  const strongestAdd = Math.max(...ITEMS.map(({ effects }) => effects.scoreAdd ?? 0));
  // Relax health and count every reward as distinct. The strongest unconditional
  // addition can then stand in for weaker additions and non-scoring rewards.
  const scoringItems = ITEMS.filter(({ effects }) => effects.scoreAdd === strongestAdd ||
    effects.scorePercent || effects.fastScore || effects.lowHealthScore ||
    effects.streakScoreHundredths || effects.periodicScore || effects.previousFailureScore ||
    effects.correctCycleFactor || effects.streakAwardHundredths || effects.distinctItemScoreHundredths);
  const comebackItem = scoringItems.find(({ effects }) => effects.previousFailureScore);
  const cycleItem = scoringItems.find(({ effects }) => effects.correctCycleFactor);
  const streakItems = scoringItems.filter(({ effects }) => effects.streakScoreHundredths || effects.streakAwardHundredths);

  // Each phase has two best totals, ending in a correct answer or a failure.
  // For streak-based bonuses, use all-correct progress as an upper bound.
  function bestFrom(round, state, totals) {
    if (round > rounds) return Math.max(...totals);
    const end = Math.min(round + rewardEvery, rounds + 1);
    let best = 0;
    for (const item of scoringItems) {
      if (item.effects.unique && state.inventory.counts[item.id]) continue;
      const next = acquireItem(state, item);
      let { inventory } = next;
      const interval = inventory.counts[cycleItem.id] ? cycleItem.effects.correctInterval : 1;
      const trackStreak = streakItems.some(({ id }) => inventory.counts[id]);
      const distinctItemCount = Math.ceil(round / rewardEvery);
      let scores = totals;
      for (let roundNumber = round; roundNumber < end; roundNumber++) {
        const context = { roundNumber, mode, distinctItemCount };
        const normal = scoreModifiers(inventory, 0, 0, context);
        const comeback = inventory.counts[comebackItem.id]
          ? scoreModifiers({ ...inventory, previousRound: { roundNumber: roundNumber - 1, outcome: 'mistake' } }, 0, 0, context)
          : normal;
        const nextScores = Array(interval * 2).fill(-Infinity);
        for (let phase = 0; phase < scores.length / 2; phase++) {
          const index = phase * 2;
          const nextPhase = (phase + 1) % interval;
          const cycleScoreFactor = interval > 1 && nextPhase === 0 ? cycleItem.effects.correctCycleFactor : 1;
          nextScores[nextPhase * 2] = Math.max(
            scores[index] + scoreFor(RULES.maxPoints, normal, cycleScoreFactor),
            scores[index + 1] + scoreFor(RULES.maxPoints, comeback, cycleScoreFactor));
          nextScores[index + 1] = Math.max(scores[index], scores[index + 1]);
        }
        scores = nextScores;
        if (trackStreak && roundNumber < rounds) {
          inventory = recordCorrectAnswer(inventory, { ...context, elapsedMs: 0 }).inventory;
        }
      }
      best = Math.max(best, bestFrom(end, { ...next, inventory }, scores));
    }
    return best;
  }

  return bestFrom(1, { health: 0, maxHealth: RULES.maxHealth, inventory: createInventory() }, [0, -Infinity]);
}

export function roundDurationMs(inventory, context = {}) {
  if (!inventory) return RULES.roundMs;
  const { timeAddMs, timeFactor } = roundModifiers(inventory, context.permanentOnly ? {} : context);
  const durationMs = Math.max(1, (RULES.roundMs + timeAddMs) * timeFactor);
  return withEventTime(durationMs, context.state) + (context.permanentOnly ? 0 : inventory.nextRoundTimeBonusMs);
}
export function pointsForElapsed(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs >= RULES.roundMs) return 0;
  if (elapsedMs <= 1500) return RULES.maxPoints;
  // 5000 points at 1.5 seconds elapsed; 1 at 14.85 seconds elapsed.
  return Math.max(1, Math.round(1 + 4999 * (14850 - elapsedMs) / 13350));
}

function scoreFor(baseScore, mods, cycleScoreFactor = mods.cycleScoreFactor ?? 1) {
  const additiveHundredths = Math.round((mods.permanentScore + mods.streakScore) * 100);
  return Math.round(baseScore * additiveHundredths *
    mods.fastScore * mods.lowHealthScore * mods.otherScore * mods.scoreFactor * cycleScoreFactor / 100);
}

// Keep the existing wire names and the boolean interface used by older callers.
export function roundOutcome(answer, elapsedMs, durationMs) {
  if (elapsedMs >= durationMs) return 'timeout';
  if (!Number.isFinite(elapsedMs)) return 'mistake';
  if (answer === true || answer === 'exact' || answer === 'correct') return 'correct';
  if (answer === 'partial' || answer === 'skip') return answer;
  return 'mistake';
}

export function resolveRound(state, answer, elapsedMs, durationMs, context = {}) {
  const eventContext = { ...context, state, elapsedMs };
  if (durationMs === undefined) durationMs = roundDurationMs(state.inventory, eventContext);
  const outcome = roundOutcome(answer === false ? context.outcome : answer, elapsedMs, durationMs);
  eventContext.outcome = outcome;
  const valid = outcome === 'correct', partial = outcome === 'partial';
  if (!valid && !partial) {
    const { state: next, damageFeedback } = resolveMistake(state, eventContext);
    return { ...finishEventEffects(next, outcome), earned: 0, valid, ...(damageFeedback && { damageFeedback }) };
  }
  // Extra time keeps the existing minimum reward after the original time limit.
  const baseScore = elapsedMs < RULES.roundMs ? pointsForElapsed(elapsedMs) : 1;
  const { inventory } = state;
  const points = baseScore * (state.events?.horror?.factor ?? 1) * (partial ? RULES.partialAnswerMultiplier : 1);
  const earned = inventory ? scoreFor(points, scoreModifiers(inventory, state.health, elapsedMs, eventContext)) : Math.round(points);
  const scored = { ...state, earned, score: state.score + earned, valid };
  if (partial) {
    scored.partial = (state.partial ?? 0) + 1;
    if (inventory) {
      const roundNumber = context.roundNumber ?? (inventory.previousRound?.roundNumber ?? 0) + 1;
      scored.inventory = { ...inventory, nextRoundTimeBonusMs: 0, previousRound: { roundNumber, elapsedMs, outcome: 'partial' } };
    }
  } else {
    scored.correct++;
    if (inventory) Object.assign(scored, resolveCorrect(state, earned, eventContext));
  }
  return finishEventEffects(scored, outcome);
}

function resolveCorrect(state, earned, context) {
  const { inventory, health, maxHealth } = state;
  const answer = recordCorrectAnswer(inventory, { ...context, earned });
  // Apply healing and the cost of the same answer together, then cap at maximum HP.
  const healed = { ...state, health: health + answer.heal };
  const damage = answer.damage ? applyItemDamage(answer.inventory, {
    ...context, state: healed, baseDamage: answer.damage, damageSource: 'correct'
  }) : { inventory: answer.inventory, health: healed.health };
  return {
    health: Math.min(maxHealth, damage.health), inventory: damage.inventory,
    ...(damage.survived && { damageFeedback: { survived: true } })
  };
}
export function skipRound(state, context = {}) {
  return finishEventEffects(resolveMistake(state, { ...context, outcome: 'skip' }).state, 'skip');
}

function resolveMistake(state, context) {
  if (!state.inventory) return { state: { ...state, health: Math.max(0, state.health - RULES.penalty) } };
  const { inventory, health, protected: shielded, survived, reducedDamage, skipGuardId, streakGuardId } =
    recordMistake(state.inventory, { ...context, state, baseDamage: RULES.penalty * (state.events?.horror?.factor ?? 1) });
  return {
    state: { ...state, health, inventory },
    damageFeedback: { shielded, survived, reducedDamage, skipGuardId, streakGuardId }
  };
}
export function shuffled(list, random = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
