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

const events = {
  [ITEM_EVENTS.ACQUIRE]: {
    begin: () => ({ maxHealthAdd: 0, heal: 0, healthFactor: 1, charges: 1 }),
    handlers: {
      maxHealthAdd: add('maxHealthAdd'),
      heal: add('heal'),
      healthFactor: (result, value) => { result.healthFactor = value; },
      shield: (result, value) => { result.charges = value; }
    },
    finish(result, { state, item }) {
      const { inventory } = state;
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
      otherScore: 1
    }),
    handlers: {
      scoreAdd: add('permanentScore'),
      scorePercent: add('otherScore'),
      fastScore(result, value, count, { elapsedMs }, item) {
        if (elapsedMs < item.effects.thresholdMs) result.fastScore += value * count;
      },
      lowHealthScore(result, value, count, { health }, item) {
        if (health <= item.effects.thresholdHealth) result.lowHealthScore += value * count;
      }
    }
  },
  [ITEM_EVENTS.CORRECT]: {
    begin: ({ inventory }) => ({ streakBonusHundredths: inventory.streakBonusHundredths, streakHeal: 0 }),
    handlers: {
      streakScoreHundredths: add('streakBonusHundredths'),
      streakHeal: add('streakHeal')
    },
    finish({ streakBonusHundredths, streakHeal }, { inventory }) {
      const healingStreak = streakHeal ? (inventory.healingStreak + 1) % 3 : 0;
      return {
        inventory: { ...inventory, streakBonusHundredths, healingStreak, nextRoundTimeBonusMs: 0 },
        heal: healingStreak === 0 ? streakHeal : 0
      };
    }
  },
  [ITEM_EVENTS.MISTAKE]: {
    begin: () => ({ nextRoundTimeBonusMs: 0 }),
    handlers: { mistakeTimeAddMs: add('nextRoundTimeBonusMs') },
    finish({ nextRoundTimeBonusMs }, { inventory }) {
      // Reset streaks, not every piece of per-item state.
      return { ...inventory, streakBonusHundredths: 0, healingStreak: 0, nextRoundTimeBonusMs };
    }
  },
  [ITEM_EVENTS.DAMAGE]: {
    begin: () => ({ damageFactor: 1, shieldId: undefined }),
    handlers: {
      mistakeDamageAdd(result, value, count, { damageSource }) {
        if (damageSource === 'mistake') result.damageFactor += value * count;
      },
      shield(result, value, count, context, item) {
        if (context.damageSource === 'mistake' && value && !result.shieldId) result.shieldId = item.id;
      }
    },
    finish({ damageFactor, shieldId }, { inventory, state, baseDamage }) {
      const counts = { ...inventory.counts };
      if (shieldId) {
        if (counts[shieldId] === 1) delete counts[shieldId];
        else counts[shieldId] -= 1;
      }
      const result = {
        inventory: { ...inventory, counts },
        protected: Boolean(shieldId),
        damageFactor
      };
      if (state && baseDamage !== undefined) {
        result.health = shieldId ? state.health : Math.max(0, state.health - baseDamage * damageFactor);
      }
      return result;
    }
  },
  [ITEM_EVENTS.REWARD]: {
    begin: () => ({ eligible: true }),
    handlers: {
      heal(result, value, count, { health, maxHealth }) {
        if (value && !(health < maxHealth)) result.eligible = false;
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
