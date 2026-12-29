import { shuffled } from '../rules.js';
import { acquireItem } from './inventory.js';
import { EVENTS } from './event-catalog.js';
import { changeStats } from './event-effects.js';
import { giveGifts, itemOffer, withoutItem } from './event-items.js';

export const EVENT_INTERVAL = 7;

// Mulberry32. A single seed lets the API replay the bag, offers and slot
// without accepting client-specified rewards or depending on UI navigation.
function randomSource(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ seed >>> 15, 1 | seed);
    x ^= x + Math.imul(x ^ x >>> 7, 61 | x);
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };
}

export function createEventManager(seed = crypto.getRandomValues(new Uint32Array(1))[0]) {
  const random = randomSource(seed);
  let bag = shuffled(EVENTS, random);
  let last, lastRound = 0;
  return {
    seed,
    open(state, context) {
      const completed = context.roundNumber - 1;
      if (completed <= lastRound || completed % EVENT_INTERVAL || !state.health || completed >= context.mode.rounds) return null;
      lastRound = completed;
      if (!bag.length) {
        bag = shuffled(EVENTS, random);
        if (bag[0] === last) {
          const i = 1 + Math.floor(random() * (bag.length - 1));
          [bag[0], bag[i]] = [bag[i], bag[0]];
        }
      }
      last = bag.shift();
      return prepareEvent(last, state, context, Math.floor(random() * 4294967296));
    }
  };
}

function prepareEvent(event, state, context, seed) {
  const choices = event.choices(state, context);
  // Going back to the same selection always shows the same items.
  const offer = removedId => itemOffer(state, context, randomSource(seed), removedId);
  let resolved = false;

  function choose(index, ...ids) {
    if (resolved || !Number.isInteger(index)) return null;
    const choice = index === -1 ? { skip: true } : choices[index];
    if (!choice || choice.disabled) return null;
    const { action, chance, prize, stats, skip } = choice;
    const removing = action === 'cut' || action === 'exchange';
    const picking = action === 'pick' || action === 'exchange';
    if (ids.length !== Number(removing) + Number(picking) || ids.some(id => typeof id !== 'string')) return null;
    const removedId = removing ? ids[0] : undefined;
    let next = removing ? withoutItem(state, removedId) : state;
    if (!next) return null;
    let items = [];
    if (picking) {
      const item = offer(removedId).find(item => item.id === ids.at(-1));
      if (!item) return null;
      const updated = acquireItem(next, item, context);
      if (updated === next) return null;
      items.push(item);
      next = updated;
    } else if (action === 'gifts') {
      ({ state: next, items } = giveGifts(state, context, randomSource(seed)));
    } else if (chance) {
      next = changeStats(next, { points: randomSource(seed)() < chance ? prize : 0 });
    } else if (!skip) {
      next = changeStats(next, stats);
    }
    resolved = true;
    return { state: next, items, removedId, choice, record: [event.id, index, ...ids] };
  }
  return { event, choices, state, context, offer, choose };
}
