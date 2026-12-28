// [outcome, elapsedMs, rewardItemId?] or ['boss', bossId, [[outcome, elapsedMs], ...]].
// Bound replay work even though endless games have no round limit.
export const MAX_RECORDED_ROUNDS = 4096;
export const MAX_RESULT_ITEMS = 4096;
export const RESULT_BODY_LIMIT = 256 * 1024;
export const BOSS_HISTORY_VERSION = 2;

export function collectedItems(rounds) {
  return rounds.flatMap(([kind, , itemId]) => kind === 'boss' || itemId === undefined ? [] : [itemId]);
}

export function createRunHistory(historyVersion) {
  let rounds = [];
  let items;

  function append(round, itemId) {
    if (rounds?.length === MAX_RECORDED_ROUNDS) {
      items = collectedItems(rounds);
      rounds = null;
    }
    if (rounds) rounds.push(round);
    else if (items && itemId !== undefined) {
      // Keep saving the result if a run outgrows the item payload budget.
      if (items.length === MAX_RESULT_ITEMS) items = null;
      else items.push(itemId);
    }
  }

  return {
    record(outcome, elapsed, itemId) {
      append(itemId === undefined ? [outcome, elapsed] : [outcome, elapsed, itemId], itemId);
    },
    recordBoss(fight) {
      append(['boss', fight.battle.bossId, fight.questions]);
    },
    result() {
      if (rounds) return { roundHistory: rounds, items: collectedItems(rounds), ...(historyVersion && { historyVersion }) };
      return items ? { items } : {};
    }
  };
}
