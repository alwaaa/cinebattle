// Synchronous, pure effect processing shared by the browser and the server.
// Only the event's local accumulator is mutated.
export const ITEM_EVENTS = Object.freeze({
  ACQUIRE: 'acquire',
  REWARD_CHOSEN: 'rewardChosen',
  ROUND_START: 'roundStart',
  SCORE: 'score',
  CORRECT: 'correct',
  MISTAKE: 'mistake',
  DAMAGE: 'damage',
  REWARD: 'reward'
});

const add = field => (result, value, count) => { result[field] += value * count; };
const setCharges = (result, value) => { result.charges = value; };

function countOtherItemTypes(state, item) {
  return Object.entries(state.inventory.counts)
    .filter(([id, count]) => id !== item.id && count > 0).length;
}

function previousRound({ inventory, roundNumber, state }) {
  const previous = inventory.previousRound;
  // Boss rounds pause effects that refer to the previous ordinary answer.
  if (roundNumber > 1 && (previous?.roundNumber === roundNumber - 1 ||
      state?.lastBossRound === roundNumber - 1)) return previous;
}

function consumeCharge(counts, id) {
  if (counts[id] === 1) delete counts[id];
  else counts[id] -= 1;
}

const events = {
  [ITEM_EVENTS.ACQUIRE]: {
    begin: () => ({ maxHealthAdd: 0, heal: 0, healthFactor: 1, charges: 1 }),
    handlers: {
      maxHealthAdd: add('maxHealthAdd'),
      heal: add('heal'),
      healPerItemType(result, value, count, { state }, item) {
        result.heal += Math.min(value * countOtherItemTypes(state, item), item.effects.healLimit);
      },
      missingHealthHealFraction(result, value, count, { state }) {
        result.heal += Math.ceil((state.maxHealth - state.health) * value);
      },
      healthFactor: (result, value) => { result.healthFactor = value; },
      chargesPerPickup: setCharges,
      shield: setCharges,
      lethalGuard: setCharges,
      skipGuard: setCharges,
      streakGuard: setCharges
    },
    finish(result, { state, item }) {
      const { inventory } = state;
      if (item.effects.unique && inventory.counts[item.id]) return state;
      const runLimit = item.effects.unique ? 1 : item.effects.runLimit;
      const acquiredCount = inventory.acquiredCounts?.[item.id] ?? 0;
      if (runLimit && acquiredCount >= runLimit) return state;
      const maxHealth = state.maxHealth + result.maxHealthAdd;
      const health = Math.min(maxHealth, Math.ceil(state.health * result.healthFactor) +
        result.heal + result.maxHealthAdd);
      const { baseScorePenaltyHundredths, instant } = item.effects;
      const count = (inventory.counts[item.id] ?? 0) + result.charges;
      const counts = instant ? inventory.counts : { ...inventory.counts, [item.id]: count };
      let next = counts === inventory.counts ? inventory : { ...inventory, counts };
      if (runLimit) next = { ...next, acquiredCounts: { ...inventory.acquiredCounts, [item.id]: acquiredCount + 1 } };
      return { ...state, health, maxHealth, inventory: baseScorePenaltyHundredths ? {
        ...next, baseScorePenaltyHundredths: Math.min(50,
          (inventory.baseScorePenaltyHundredths ?? 0) + baseScorePenaltyHundredths)
      } : next };
    }
  },
  [ITEM_EVENTS.REWARD_CHOSEN]: {
    begin: () => ({ heal: 0 }),
    handlers: { rewardHeal: add('heal') },
    finish({ heal }, { state }) {
      return heal ? { ...state, health: Math.min(state.maxHealth, state.health + heal) } : state;
    }
  },
  [ITEM_EVENTS.ROUND_START]: {
    begin: () => ({ timeAddMs: 0, timeFactor: 1 }),
    handlers: {
      timeAddMs: add('timeAddMs'),
      lowHealthTimeAddMs(result, value, count, { state }, item) {
        if (state && state.health > 0 && state.health <= item.effects.thresholdHealth) {
          result.timeAddMs += value * count;
        }
      },
      fullHealthTimeAddMs(result, value, count, { state }) {
        if (state && state.health === state.maxHealth) result.timeAddMs += value * count;
      },
      timeFactor: (result, value, count) => { result.timeFactor *= value ** count; }
    }
  },
  [ITEM_EVENTS.SCORE]: {
    begin: ({ inventory }) => ({
      permanentScore: 1 - (inventory.baseScorePenaltyHundredths ?? 0) / 100,
      streakScore: inventory.streakBonusHundredths / 100,
      fastScore: 1,
      lowHealthScore: 1,
      otherScore: 1,
      scoreFactor: 1
    }),
    handlers: {
      scoreAdd: add('permanentScore'),
      distinctItemScoreHundredths(result, value, count, { entries, distinctItemCount = entries.length }, item) {
        result.permanentScore += Math.min(value * distinctItemCount, item.effects.distinctItemScoreLimitHundredths ?? Infinity) / 100;
      },
      streakAwardHundredths(result, value, count, { inventory }, item) {
        result.permanentScore += (inventory.progress?.[item.id]?.bonusHundredths ?? 0) / 100;
      },
      correctCycleFactor(result, value, count, { inventory, outcome }, item) {
        if (outcome === 'partial') return;
        const answers = inventory.progress?.[item.id]?.answers ?? 0;
        if (answers + 1 === item.effects.correctInterval) {
          result.cycleScoreFactor = (result.cycleScoreFactor ?? 1) * value;
        }
      },
      scorePercent: add('otherScore'),
      scoreFactor: (result, value) => { result.scoreFactor *= value; },
      fullHealthScoreAdd(result, value, count, { health, state }) {
        if (state && health === state.maxHealth) result.permanentScore += value * count;
      },
      periodicScore(result, value, count, { roundNumber }, item) {
        if (roundNumber > 0 && roundNumber % item.effects.roundInterval === 0) result.otherScore += value * count;
      },
      previousFastScoreAdd(result, value, count, context, item) {
        const previous = previousRound(context);
        if (previous?.outcome === 'correct' && previous.elapsedMs < item.effects.thresholdMs) {
          result.permanentScore += value * count;
        }
      },
      previousFailureScore(result, value, count, context) {
        const previous = previousRound(context);
        if (previous && ['mistake', 'timeout', 'skip'].includes(previous.outcome)) result.otherScore += value * count;
      },
      fastScore(result, value, count, { elapsedMs }, item) {
        if (elapsedMs < item.effects.thresholdMs) result.fastScore += value * count;
      },
      lowHealthScore(result, value, count, { health }, item) {
        if (health <= item.effects.thresholdHealth) result.lowHealthScore += value * count;
      }
    }
  },
  [ITEM_EVENTS.CORRECT]: {
    begin: ({ inventory }) => ({
      streakBonusHundredths: inventory.streakBonusHundredths, streakHeal: 0, heal: 0,
      damage: 0, progress: { ...inventory.progress }
    }),
    handlers: {
      streakScoreHundredths(result, value, count, context, item) {
        // Copies may have joined the streak on different answers.
        const previous = result.progress[item.id] ?? [];
        result.progress[item.id] = Array.from({ length: count }, (_, i) => (previous[i] ?? 0) + value);
        result.streakBonusHundredths += value * count;
      },
      streakHeal: add('streakHeal'),
      correctDamage: add('damage'),
      correctCycleFactor({ progress }, value, count, context, item) {
        const answers = (progress[item.id]?.answers ?? 0) + 1;
        progress[item.id] = { answers: answers % item.effects.correctInterval };
      },
      streakAwardHundredths({ progress }, value, count, context, item) {
        const { streakInterval, streakLimitHundredths } = item.effects;
        const { answers = 0, bonusHundredths = 0 } = progress[item.id] ?? {};
        if (bonusHundredths >= streakLimitHundredths) return;
        progress[item.id] = answers + 1 === streakInterval
          ? { answers: 0, bonusHundredths: Math.min(streakLimitHundredths, bonusHundredths + value) }
          : { answers: answers + 1, bonusHundredths };
      },
      fastHeal(result, value, count, { elapsedMs }, item) {
        if (elapsedMs < item.effects.thresholdMs) result.heal += value * count;
      },
      mistakeRecoveryHeal(result, value, count, { inventory }, item) {
        if (!result.progress[item.id]?.pendingHeal) return;
        result.heal += value;
        result.progress[item.id] = { pendingHeal: false };
        result.counts ??= { ...inventory.counts };
        consumeCharge(result.counts, item.id);
      }
    },
    finish({ streakBonusHundredths, streakHeal, heal, damage, progress, counts }, { inventory, roundNumber, elapsedMs }) {
      const healingStreak = streakHeal ? (inventory.healingStreak + 1) % 3 : 0;
      return {
        inventory: {
          ...inventory, ...(counts && { counts }), streakBonusHundredths, healingStreak, nextRoundTimeBonusMs: 0,
          ...(Object.keys(progress).length && { progress }),
          previousRound: { roundNumber, elapsedMs, outcome: 'correct' }
        },
        heal: heal + (healingStreak === 0 ? streakHeal : 0),
        damage
      };
    }
  },
  [ITEM_EVENTS.MISTAKE]: {
    begin: () => ({ nextRoundTimeBonusMs: 0, streakItems: [] }),
    handlers: {
      mistakeTimeAddMs: add('nextRoundTimeBonusMs'),
      skipGuard(result, value, count, { outcome }, item) {
        if (outcome === 'skip') result.skipGuardId ??= item.id;
      },
      streakGuard(result, value, count, context, item) {
        result.streakGuardId ??= item.id;
      },
      streakAwardHundredths({ streakItems }, value, count, context, item) {
        streakItems.push(item.id);
      },
      streakScoreHundredths({ streakItems }, value, count, context, item) {
        streakItems.push(item.id);
      }
    },
    finish({ nextRoundTimeBonusMs, skipGuardId, streakGuardId, streakItems },
      { inventory, roundNumber, elapsedMs, outcome }) {
      const next = { ...inventory, nextRoundTimeBonusMs, previousRound: { roundNumber, elapsedMs, outcome } };
      const guardId = skipGuardId ?? streakGuardId;
      if (guardId) {
        next.counts = { ...inventory.counts };
        consumeCharge(next.counts, guardId);
      } else {
        next.streakBonusHundredths = 0;
        next.healingStreak = 0;
        for (const id of streakItems) {
          const progress = inventory.progress?.[id];
          if (Array.isArray(progress)) next.progress = { ...next.progress, [id]: [] };
          if (progress?.answers) next.progress = { ...next.progress, [id]: { ...progress, answers: 0 } };
        }
      }
      return { inventory: next, skipGuardId, streakGuardId: skipGuardId ? undefined : streakGuardId };
    }
  },
  [ITEM_EVENTS.DAMAGE]: {
    begin: () => ({ damageFactor: 1, reductionFactor: 1, shieldId: undefined, guardId: undefined }),
    handlers: {
      mistakeDamageAdd(result, value, count, { damageSource }) {
        if (damageSource === 'mistake') result.damageFactor += value * count;
      },
      mistakeDamageFactor(result, value, count, { damageSource }) {
        if (damageSource === 'mistake') result.reductionFactor *= value;
      },
      shield(result, value, count, context, item) {
        if (context.damageSource === 'mistake' && value && !result.shieldId) result.shieldId = item.id;
      },
      lethalGuard(result, value, count, context, item) {
        if (value && !result.guardId) result.guardId = item.id;
      },
      mistakeRecoveryHeal(result, value, count, { damageSource, outcome }, item) {
        if (damageSource === 'mistake' && outcome) result.recoveryItemId = item.id;
      }
    },
    finish({ damageFactor, reductionFactor, shieldId, guardId, recoveryItemId }, { inventory, state, baseDamage }) {
      const counts = { ...inventory.counts };
      const result = {
        inventory: { ...inventory, counts },
        protected: false,
        survived: false,
        damageFactor: damageFactor * reductionFactor
      };
      if (state && baseDamage !== undefined) {
        const damage = Math.round(baseDamage * result.damageFactor);
        result.protected = Boolean(shieldId && damage > 0);
        result.survived = Boolean(!result.protected && guardId && state.health > 0 && damage >= state.health);
        result.reducedDamage = damage < Math.round(baseDamage * damageFactor) ? damage : undefined;
        if (result.protected) consumeCharge(counts, shieldId);
        if (result.survived) consumeCharge(counts, guardId);
        if (recoveryItemId && !result.protected) {
          result.inventory.progress = { ...inventory.progress, [recoveryItemId]: { pendingHeal: true } };
        }
        result.health = result.protected ? state.health : result.survived ? 1 : Math.max(0, state.health - damage);
      } else if (shieldId) {
        consumeCharge(counts, shieldId);
        result.protected = true;
      }
      return result;
    }
  },
  [ITEM_EVENTS.REWARD]: {
    begin: () => ({ eligible: true }),
    handlers: {
      heal(result, value, count, { health, maxHealth }, item) {
        if (value && !(health < maxHealth) && !item.effects.allowAtFullHealth) result.eligible = false;
      },
      unique(result, value, count, { state }, item) {
        if (value && (state?.inventory?.counts[item.id] || state?.inventory?.acquiredCounts?.[item.id])) result.eligible = false;
      },
      runLimit(result, value, count, { state }, item) {
        if ((state?.inventory?.acquiredCounts?.[item.id] ?? 0) >= value) result.eligible = false;
      }
    },
    finish: result => result.eligible
  }
};

// Effects are declared as data in items.js. Entries are in catalog order
// so that effects (including consumption of a shield) remain deterministic.
export function processItemEvent(event, context) {
  if (!Object.hasOwn(events, event)) throw new Error('Unknown item event: ' + event);
  const definition = events[event];
  const result = definition.begin(context);
  for (const { item, count } of context.entries) {
    for (const key of Object.keys(item.effects)) {
      if (Object.hasOwn(definition.handlers, key)) {
        definition.handlers[key](result, item.effects[key], count, context, item);
      }
    }
  }
  return definition.finish ? definition.finish(result, context) : result;
}
