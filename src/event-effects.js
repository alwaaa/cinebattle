// Only ordinary answers advance these effects. Boss questions have their own clock.
export function finishEventEffects(state, outcome) {
  const { contract, horror } = state.events ?? {};
  if (!contract && !horror) return state;
  const events = { ...state.events };
  let { score, health } = state;
  if (horror) {
    if (horror.left === 1) delete events.horror;
    else events.horror = { ...horror, left: horror.left - 1 };
  }
  if (contract && outcome !== 'partial') {
    if (outcome !== 'correct') {
      health = Math.max(0, health - contract.penalty);
      delete events.contract;
    } else if (contract.progress + 1 === contract.target) {
      score += contract.reward;
      delete events.contract;
    } else {
      events.contract = { ...contract, progress: contract.progress + 1 };
    }
  }
  return { ...state, score, health, events };
}

export function changeStats(state, { points = 0, hp = 0, max = 0, multiplier = 0, time = 0, ...effects }) {
  const maxHealth = state.maxHealth + max;
  return {
    ...state, score: state.score + points, maxHealth, health: Math.min(maxHealth, state.health + hp),
    events: {
      ...state.events, ...effects,
      ...(multiplier && { scoreHundredths: (state.events.scoreHundredths ?? 0) + multiplier }),
      ...(time && { timeMs: (state.events.timeMs ?? 0) + time })
    }
  };
}

export function withEventTime(duration, state) {
  const offset = state?.events?.timeMs ?? 0;
  // Do not change item-only durations in runs without a pace adjustment.
  return offset ? Math.max(5000, duration + offset) : duration;
}

export function clearRehearsal(run) {
  if (!run.events?.rehearsal) return run;
  const { rehearsal, ...events } = run.events;
  return { ...run, events };
}
