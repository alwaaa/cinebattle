import { rankResults } from './rank-results.js';
import { CLASSIC_MODE } from './classic-mode.js';
import { resultMode } from './game-modes.js';

const key = 'cinebattle:results:v1';
const pendingPrefix = 'cinebattle:pending:v1:';
const browserStorage = () => globalThis.localStorage;
const validId = id => typeof id === 'string' && id.length === 32 && !/[^0-9a-f]/.test(id);
const validResult = entry => validId(entry?.id) && typeof entry.nickname === 'string' &&
  typeof entry.anonymous === 'boolean' && Number.isSafeInteger(entry.score) &&
  entry.score >= 0 && Number.isSafeInteger(entry.health) && entry.health >= 0;

function readResults() {
  const entries = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (!Array.isArray(entries)) throw new Error('Повреждены локальные результаты.');
  return entries;
}

export function saveLocalResult({ roundHistory, eventHistory, eventSeed, ...result }) {
  const results = readResults();
  if (results.some(entry => entry?.id === result.id)) return;
  results.push({ ...result, createdAt: new Date().toISOString() });
  localStorage.setItem(key, JSON.stringify(results));
}

export function getLocalLeaderboard(mode = CLASSIC_MODE.id) {
  try {
    return rankResults(readResults().filter(entry => typeof entry?.nickname === 'string' &&
      Number.isSafeInteger(entry.score) && Number.isFinite(entry.health) &&
      typeof entry.createdAt === 'string' && resultMode(entry) === mode));
  }
  catch { return []; }
}

export function createPendingResults(storage = browserStorage, receiptsOnly = false) {
  const prefix = receiptsOnly ? 'cinebattle:receipts:v1:' : pendingPrefix;
  const volatile = new Map();

  function write(id, entry) {
    try {
      if (entry) storage().setItem(prefix + id, JSON.stringify(entry));
      else storage().removeItem(prefix + id);
      volatile.delete(id);
      return true;
    } catch {
      volatile.set(id, entry);
      return false;
    }
  }

  return {
    add(result) {
      return write(result.id, { result, queuedAt: Date.now() });
    },
    list() {
      const entries = new Map();
      try {
        const store = storage();
        for (let i = 0; i < store.length; i++) {
          const itemKey = store.key(i);
          if (!itemKey?.startsWith(prefix)) continue;
          try {
            const entry = JSON.parse(store.getItem(itemKey));
            if ((receiptsOnly ? validId(entry?.result?.id) : validResult(entry?.result)) && itemKey === prefix + entry.result.id &&
                (entry.rejected === undefined || entry.rejected === true)) {
              entries.set(entry.result.id, { ...entry, durable: true });
            }
          } catch { /* Skip this entry and continue reading the rest. */ }
        }
      } catch { /* Storage can be blocked even while reading. */ }
      for (const [id, entry] of volatile) {
        if (entry) entries.set(id, { ...entry, durable: false });
        else entries.delete(id);
      }
      return [...entries.values()].filter(entry => !entry.rejected)
        .sort((a, b) => (a.queuedAt ?? 0) - (b.queuedAt ?? 0));
    },
    settle(result, rejected) {
      write(result.id, rejected ? { result, rejected: true } : null);
    }
  };
}
