import { rankResults } from './rank-results.js';

const key = 'cinebattle:results:v1';

function readResults() {
  return JSON.parse(localStorage.getItem(key) ?? '[]');
}

export function saveLocalResult(result) {
  const results = readResults();
  if (results.some(entry => entry.id === result.id)) return;
  results.push({ ...result, createdAt: new Date().toISOString() });
  localStorage.setItem(key, JSON.stringify(results));
}

export function getLocalLeaderboard() {
  return rankResults(readResults());
}
