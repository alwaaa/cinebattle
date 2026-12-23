import { getLocalLeaderboard, saveLocalResult } from './local-results.js';

let mode;
const apiBase = window.location.hostname === 'alwaaa.github.io'
  ? 'https://cinebattle.onrender.com'
  : '.';

function request(path, options) {
  return fetch(apiBase + path, { ...options, signal: AbortSignal.timeout(30000) });
}

async function loadLeaderboard() {
  if (mode === 'local') return { entries: getLocalLeaderboard(), mode };
  const response = await request('/api/leaderboard');
  const contentType = response.headers.get('Content-Type') ?? '';
  if (mode === undefined && (response.status === 404 || response.status === 405 ||
      (response.ok && contentType.includes('text/html')))) {
    mode = 'local';
    return { entries: getLocalLeaderboard(), mode };
  }
  if (!response.ok) throw new Error('Не удалось загрузить результаты.');
  const entries = await response.json();
  if (!Array.isArray(entries)) throw new Error('Не удалось прочитать результаты.');
  mode = 'server';
  return { entries, mode };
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
