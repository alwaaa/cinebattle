// Synchronous, pure effect processing shared by the browser and the server.
// Only the event's local accumulator is mutated.
export const ITEM_EVENTS = Object.freeze({
  ACQUIRE: 'acquire',
  ROUND_START: 'roundStart',
  SCORE: 'score',
  CORRECT: 'correct',
  MISTAKE: 'mistake',
  DAMAGE: 'damage',
  REWARD: 'reward'
});

const add = field => (result, value, count) => { result[field] += value * count; };

function previousRound({ inventory, roundNumber }) {
  const previous = inventory.previousRound;
  if (roundNumber > 1 && previous?.roundNumber === roundNumber - 1) return previous;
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
      healthFactor: (result, value) => { result.healthFactor = value; },
      shield: (result, value) => { result.charges = value; },
      lethalGuard: (result, value) => { result.charges = value; }
    },
    finish(result, { state, item }) {
      const { inventory } = state;
      if (item.effects.unique && inventory.counts[item.id]) return state;
      const maxHealth = state.maxHealth + result.maxHealthAdd;
      const health = Math.min(maxHealth, Math.ceil(state.health * result.healthFactor) +
        result.heal + result.maxHealthAdd);
      if (result.heal) return { ...state, health };
      const count = (inventory.counts[item.id] ?? 0) + result.charges;
      return {
        ...state, health, maxHealth,
        inventory: { ...inventory, counts: { ...inventory.counts, [item.id]: count } }
      };
    }
  },
  [ITEM_EVENTS.ROUND_START]: {
    begin: () => ({ timeAddMs: 0, timeFactor: 1 }),
    handlers: {
      timeAddMs: add('timeAddMs'),
      timeFactor: (result, value, count) => { result.timeFactor *= value ** count; }
    }
  },
  [ITEM_EVENTS.SCORE]: {
    begin: ({ inventory }) => ({
      permanentScore: 1,
      streakScore: inventory.streakBonusHundredths / 100,
      fastScore: 1,
      lowHealthScore: 1,
      otherScore: 1,
      scoreFactor: 1
    }),
    handlers: {
      scoreAdd: add('permanentScore'),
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
        if (previous && previous.outcome !== 'correct') result.otherScore += value * count;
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
    begin: ({ inventory }) => ({ streakBonusHundredths: inventory.streakBonusHundredths, streakHeal: 0, fastHeal: 0 }),
    handlers: {
      streakScoreHundredths: add('streakBonusHundredths'),
      streakHeal: add('streakHeal'),
      fastHeal(result, value, count, { elapsedMs }, item) {
        if (elapsedMs < item.effects.thresholdMs) result.fastHeal += value * count;
      }
    },
    finish({ streakBonusHundredths, streakHeal, fastHeal }, { inventory, roundNumber, elapsedMs }) {
      const healingStreak = streakHeal ? (inventory.healingStreak + 1) % 3 : 0;
      return {
        inventory: {
          ...inventory, streakBonusHundredths, healingStreak, nextRoundTimeBonusMs: 0,
          previousRound: { roundNumber, elapsedMs, outcome: 'correct' }
        },
        heal: fastHeal + (healingStreak === 0 ? streakHeal : 0)
      };
    }
  },
  [ITEM_EVENTS.MISTAKE]: {
    begin: () => ({ nextRoundTimeBonusMs: 0 }),
    handlers: { mistakeTimeAddMs: add('nextRoundTimeBonusMs') },
    finish({ nextRoundTimeBonusMs }, { inventory, roundNumber, elapsedMs, outcome }) {
      // Reset streaks, not every piece of per-item state.
      return {
        ...inventory, streakBonusHundredths: 0, healingStreak: 0, nextRoundTimeBonusMs,
        previousRound: { roundNumber, elapsedMs, outcome }
      };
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
      }
    },
    finish({ damageFactor, reductionFactor, shieldId, guardId }, { inventory, state, baseDamage }) {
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
      heal(result, value, count, { health, maxHealth }) {
        if (value && !(health < maxHealth)) result.eligible = false;
      },
      unique(result, value, count, { state }, item) {
        if (value && state?.inventory?.counts[item.id]) result.eligible = false;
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
