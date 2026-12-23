export const RULES = Object.freeze({ rounds: 10, roundMs: 15000, maxHealth: 100, penalty: 20, maxPoints: 5000 });
export function pointsForElapsed(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs >= RULES.roundMs) return 0;
  if (elapsedMs <= 1500) return RULES.maxPoints;
  // 5000 points at 1.5 seconds elapsed; 1 at 14.85 seconds elapsed.
  return Math.max(1, Math.round(1 + 4999 * (14850 - elapsedMs) / 13350));
}
export function normalize(value) {
  return String(value).normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
export function matchesMovie(value, movie) {
  const clean = normalize(value);
  return !!clean && [movie.title, ...movie.aliases].some(alias => {
    const expected = normalize(alias);
    return clean === expected || clean === expected + ' ' + movie.year;
  });
}
export function resolveRound(state, correct, elapsedMs) {
  const valid = correct && elapsedMs < RULES.roundMs;
  const earned = valid ? pointsForElapsed(elapsedMs) : 0;
  return { score: state.score + earned, health: valid ? state.health : Math.max(0, state.health - RULES.penalty), correct: state.correct + Number(valid), earned, valid };
}
export function skipRound(state) {
  return { score: state.score, health: Math.max(0, state.health - RULES.penalty), correct: state.correct };
}
export function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
