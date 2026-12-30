// [outcome, elapsedMs, rewardItemId?] or ['boss', bossId, [[outcome, elapsedMs], ...]].
export const ROUND_OUTCOMES = Object.freeze(['correct', 'partial', 'mistake', 'skip', 'timeout']);
// Bound replay work even though endless games have no round limit.
export const MAX_RECORDED_ROUNDS = 4096;
export const MAX_RESULT_ITEMS = 4096;
export const RESULT_BODY_LIMIT = 256 * 1024;
export const BOSS_HISTORY_VERSION = 2;
export const EVENT_HISTORY_VERSION = 3;

export function collectedItems(rounds) {
  return rounds.flatMap(([kind, , itemId]) => kind === 'boss' || itemId === undefined ? [] : [itemId]);
}

export function createRunHistory(historyVersion, eventSeed) {
  let rounds = [];
  let items = [];
  let eventHistory = [];
  let eventItems = [];

  function append(round, itemId) {
    if (rounds?.length === MAX_RECORDED_ROUNDS) rounds = eventHistory = null;
    rounds?.push(round);
    if (items) {
      // The scheduled reward precedes the event, even though it is recorded with the next answer.
      if (itemId !== undefined) items.push(itemId);
      items.push(...eventItems);
      if (items.length > MAX_RESULT_ITEMS) items = null;
    }
    eventItems = [];
  }

  return {
    record(outcome, elapsed, itemId) {
      append(itemId === undefined ? [outcome, elapsed] : [outcome, elapsed, itemId], itemId);
    },
    recordBoss(fight) {
      append(['boss', fight.battle.bossId, fight.questions]);
    },
    recordEvent(result) {
      eventHistory?.push(result.record);
      eventItems = result.items.map(item => item.id);
    },
    result() {
      if (rounds) return { roundHistory: rounds.slice(), items: items.slice(), ...(historyVersion && { historyVersion }),
        ...(historyVersion === EVENT_HISTORY_VERSION && { eventSeed, eventHistory: eventHistory.slice() }) };
      return items ? { items: items.slice() } : {};
    }
  };
}
