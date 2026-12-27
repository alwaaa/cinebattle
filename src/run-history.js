// Each round is [outcome, elapsedMs, rewardItemId?]. Keep the payload and replay
// work bounded even though endless games themselves have no round limit.
export const MAX_RECORDED_ROUNDS = 4096;
export const RESULT_BODY_LIMIT = 256 * 1024;
