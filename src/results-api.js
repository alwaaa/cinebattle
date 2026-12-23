import { getLocalLeaderboard, saveLocalResult } from './local-results.js';
import { paginateResults } from './leaderboard-pages.js';

let mode;
const apiBase = window.location.hostname === 'alwaaa.github.io'
  ? 'https://cinebattle.onrender.com'
  : '.';

function request(path, options) {
  return fetch(apiBase + path, { ...options, signal: AbortSignal.timeout(30000) });
}

async function loadLeaderboard(page = 1) {
  if (mode === 'local') return { ...paginateResults(getLocalLeaderboard(), page), mode };
  const response = await request('/api/leaderboard?page=' + page);
  const contentType = response.headers.get('Content-Type') ?? '';
  if (mode === undefined && (response.status === 404 || response.status === 405 ||
      (response.ok && contentType.includes('text/html')))) {
    mode = 'local';
    return { ...paginateResults(getLocalLeaderboard(), page), mode };
  }
  if (!response.ok) throw new Error('Не удалось загрузить результаты.');
  const result = await response.json();
  if (Array.isArray(result)) {
    mode = 'server';
    return { ...paginateResults(result, page), mode };
  }
  if (!Array.isArray(result.entries) || !Number.isInteger(result.page) || !Number.isInteger(result.pages)) {
    throw new Error('Не удалось прочитать результаты.');
  }
  mode = 'server';
  return { ...result, mode };
}

export async function saveResult(player, score, health, id) {
  if (mode === undefined) await loadLeaderboard();
  const result = { ...player, score, health, id };
  if (mode === 'local') {
    saveLocalResult(result);
    return mode;
  }
  const response = await request('/api/results', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(result)
  });
  if (!response.ok || !(await response.json()).saved) throw new Error('Не удалось сохранить результат.');
  return mode;
}

export { loadLeaderboard as getLeaderboard };
