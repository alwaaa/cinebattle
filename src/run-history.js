// Each round is [outcome, elapsedMs, rewardItemId?]. Keep the payload and replay
// work bounded even though endless games themselves have no round limit.
export const MAX_RECORDED_ROUNDS = 4096;
export const MAX_RESULT_ITEMS = 4096;
export const RESULT_BODY_LIMIT = 256 * 1024;

function collectedItems(rounds) {
  return rounds.flatMap(([, , itemId]) => itemId === undefined ? [] : [itemId]);
}

export function createRunHistory() {
  let rounds = [];
  let items;

  return {
    record(outcome, elapsed, itemId) {
      if (rounds?.length === MAX_RECORDED_ROUNDS) {
        items = collectedItems(rounds);
        rounds = null;
      }
      if (rounds) {
        rounds.push(itemId === undefined ? [outcome, elapsed] : [outcome, elapsed, itemId]);
      } else if (items && itemId !== undefined) {
        // Keep saving the result if a run outgrows the item payload budget.
        if (items.length === MAX_RESULT_ITEMS) items = null;
        else items.push(itemId);
      }
    },
    result() {
      if (rounds) return { roundHistory: rounds, items: collectedItems(rounds) };
      return items ? { items } : {};
    }
  };
}
