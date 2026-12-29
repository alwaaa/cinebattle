import { createPendingResults, getLocalLeaderboard, saveLocalResult } from './local-results.js';
import { LEADERBOARD_LIMIT, paginateResults } from './leaderboard-pages.js';
import { apiBase } from './api-base.js';
import { CLASSIC_MODE } from './classic-mode.js';
import { resultMode } from './game-modes.js';
import { topTenPlace } from './rank-results.js';
import { BOSS_HISTORY_VERSION, EVENT_HISTORY_VERSION } from './run-history.js';

let mode;

export class LeaderboardModeUnavailableError extends Error {}

function request(path, options) {
  return fetch(apiBase(window.location) + path, { ...options, signal: AbortSignal.timeout(30000) });
}

async function loadLeaderboard(page = 1, gameMode = CLASSIC_MODE.id, all = false) {
  const formatEntries = entries => all
    ? { entries: entries.slice(0, LEADERBOARD_LIMIT), page: 1, pages: 1, mode }
    : { ...paginateResults(entries, page), mode };
  if (mode === 'local') return formatEntries(getLocalLeaderboard(gameMode));
  const params = new URLSearchParams({ page, mode: gameMode });
  if (all) params.set('all', '1');
  const response = await request('/api/leaderboard?' + params);
  const contentType = response.headers.get('Content-Type') ?? '';
  if (mode === undefined && apiBase(window.location) === '.' && (response.status === 404 || response.status === 405 ||
      (response.ok && contentType.includes('text/html')))) {
    mode = 'local';
    return formatEntries(getLocalLeaderboard(gameMode));
  }
  if (!response.ok) throw new Error('Не удалось загрузить результаты.');
  const result = await response.json();
  // Older servers ignore the mode parameter and return their classic leaderboard.
  if ((result?.gameMode ?? CLASSIC_MODE.id) !== gameMode) {
    throw new LeaderboardModeUnavailableError();
  }
  if (Array.isArray(result)) {
    mode = 'server';
    return formatEntries(result);
  }
  if (!Array.isArray(result?.entries) || !Number.isInteger(result.page) || !Number.isInteger(result.pages)) {
    throw new Error('Не удалось прочитать результаты.');
  }
  mode = 'server';
  return { ...result, mode };
}

export async function getFullLeaderboard(gameMode) {
  const first = await loadLeaderboard(1, gameMode, true);
  // Servers without full-list support return the first ordinary page.
  const remaining = await Promise.all(Array.from({ length: first.pages - 1 }, (_, index) =>
    loadLeaderboard(index + 2, gameMode)
  ));
  return { entries: first.entries.concat(...remaining.map(page => page.entries)), mode: first.mode };
}

function retryAfterMs(value) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}

async function sendResult(result) {
  if (mode !== 'local') {
    const response = await request('/api/results?includePlace=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The server derives these items from the replay. Avoid sending them twice.
      body: JSON.stringify([BOSS_HISTORY_VERSION, EVENT_HISTORY_VERSION].includes(result.historyVersion)
        ? { ...result, items: undefined } : result)
    });
    const html = response.headers.get('Content-Type')?.includes('text/html');
    const receipt = response.ok && !html ? await response.json() : null;
    if (receipt?.saved === true) {
      mode = 'server';
      return { status: 'saved', place: receipt.place };
    }
    if ([400, 422].includes(response.status) && !html) {
      const error = await response.json().catch(() => null);
      if (error?.code === 'INVALID_RESULT' || error?.error === 'Некорректный результат.') return { status: 'rejected' };
    }
    if (mode === undefined && apiBase(window.location) === '.' &&
        ([404, 405].includes(response.status) || (response.ok && html))) await loadLeaderboard();
    if (mode !== 'local') return { status: 'retry', delay: retryAfterMs(response.headers.get('Retry-After')) };
  }
  saveLocalResult(result);
  return { status: 'local', place: topTenPlace(getLocalLeaderboard(resultMode(result)), result.id) };
}

export function createResultQueue({
  pending = createPendingResults(), send = sendResult, onStatus = () => {},
  online = () => globalThis.navigator?.onLine !== false, retryDelays = [3000, 10000],
  now = () => Date.now()
} = {}) {
  let running = false, addedDuringSend = false, retries = 0, timer, blockedUntil = 0;

  function report({ result, durable }, status, place) {
    onStatus({ id: result.id, durable, status, ...(place == null ? {} : { place }) });
  }

  function schedule(delay) {
    // Keep longer server cooldowns in memory without overflowing browser timers.
    if (delay > 2147483647 || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, delay);
  }

  async function flush() {
    if (running) return;
    if (!online()) return;
    const wait = blockedUntil - now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    running = true;
    try {
      do {
        addedDuringSend = false;
        for (const entry of pending.list()) {
          report(entry, 'sending');
          let outcome;
          try { outcome = await send(entry.result); }
          catch { outcome = { status: 'retry' }; }
          if (outcome.status === 'retry') {
            for (const waiting of pending.list()) report(waiting, 'queued');
            const delay = Math.max(outcome.delay ?? 0, retryDelays[retries] ?? 0);
            blockedUntil = now() + delay;
            if (online() && retries < retryDelays.length) {
              retries++;
              schedule(delay);
            }
            return;
          }
          pending.settle(entry.result, outcome.status === 'rejected');
          report(entry, outcome.status, outcome.place);
        }
      } while (addedDuringSend);
      retries = 0;
    } finally {
      running = false;
    }
  }

  return {
    add(result) {
      const durable = pending.add(result);
      report({ result, durable }, 'queued');
      addedDuringSend = true;
      retries = 0;
      void flush();
    },
    resume() {
      retries = 0;
      return flush();
    }
  };
}

export { loadLeaderboard as getLeaderboard };
