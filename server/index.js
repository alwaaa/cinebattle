import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createResultStore } from './store.js';
import { createPostgresPool, createPostgresStore, logDatabaseError } from './postgres-store.js';
import { validateResult } from './results.js';
import { rankResults, topTenPlace } from '../src/rank-results.js';
import { LEADERBOARD_LIMIT, PAGE_SIZE, paginateResults } from '../src/leaderboard-pages.js';
import { listCatalog } from './catalog-store.js';
import { loadLocalEnv } from './env.js';
import { RULES } from '../rules.js';
import { createRateLimiter } from './rate-limit.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { isGameMode } from '../src/game-modes.js';
import { RESULT_BODY_LIMIT } from '../src/run-history.js';
import { createSessions } from './sessions.js';
import { GameError } from './game.js';
import { socketLoader } from './frame-delivery.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

function leaderboardEntry({ nickname, score, health, completedRounds, items }, mode) {
  const entry = { nickname, score, health };
  if (mode === ENDLESS_MODE.id && completedRounds != null) entry.completedRounds = completedRounds;
  if (Array.isArray(items)) entry.items = items;
  return entry;
}

async function readJson(req, limit = RESULT_BODY_LIMIT) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw new Error('Слишком большой запрос.');
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (length > 4096 && input?.roundHistory === undefined && !Array.isArray(input?.items)) {
    throw new Error('Слишком большой запрос.');
  }
  return input;
}

export function createAppServer({
  dataFile = resolve(root, 'data/results.json'), databaseUrl, catalog, rateLimit, legacyApi = false, gameOptions,
  pool = databaseUrl ? createPostgresPool(databaseUrl) : null
} = {}) {
  const store = pool ? createPostgresStore(databaseUrl, pool) : createResultStore(dataFile);
  const getCatalog = catalog ?? (pool ? () => listCatalog(pool) : null);
  const limiter = createRateLimiter(rateLimit);
  const sessions = createSessions(getCatalog, store, {
    journalPath: process.env.CINEBATTLE_SESSION_DB,
    loadImage: process.env.CINEBATTLE_FRAME_SOCKET ? socketLoader(process.env.CINEBATTLE_FRAME_SOCKET) : undefined,
    ...gameOptions
  });
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = decodeURIComponent(url.pathname);
      if (path.startsWith('/api/')) {
        res.setHeader('Vary', 'Origin');
        const allowedOrigin = process.env.PAGES_ORIGIN || 'https://alwaaa.github.io';
        const localPreview = !process.env.RENDER && /^http:\/\/(localhost|127\.0\.0\.1):55\d\d$/.test(req.headers.origin ?? '');
        if (req.headers.origin === allowedOrigin || localPreview) {
          res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
        }
        const retryAfter = limiter.retryAfter(req, path);
        if (retryAfter) {
          res.setHeader('Retry-After', retryAfter);
          return json(res, 429, { error: 'Слишком много запросов. Попробуй позже.' });
        }
        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          return res.end();
        }
      }
      if (path.startsWith('/api/game/') && req.method === 'POST') {
        const handler = new Map([
          ['/api/game/start', sessions.start], ['/api/game/act', sessions.act], ['/api/game/retry', sessions.retry],
          ['/api/game/frame', sessions.frame]
        ]).get(path);
        if (!handler) return json(res, 404, { code: 'NOT_FOUND' });
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
          return json(res, 415, { code: 'JSON_REQUIRED' });
        }
        let input;
        try { input = await readJson(req, 4096); }
        catch { return json(res, 400, { code: 'INVALID_JSON' }); }
        if (!input || typeof input !== 'object' || Array.isArray(input)) return json(res, 400, { code: 'INVALID_ACTION' });
        try {
          const output = await handler(input);
          if (handler === sessions.frame) {
            res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': output.length,
              'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
            return res.end(output);
          }
          return json(res, 200, output);
        }
        catch (error) {
          if (error instanceof GameError) return json(res, error.status, { code: error.message });
          throw error;
        }
      }
      if (path === '/api/movies' && req.method === 'GET') {
        try {
          const movies = await getCatalog?.();
          if (!movies || movies.length < RULES.rounds) return json(res, 503, { error: 'Catalog unavailable or insufficient films' });
          if (legacyApi) return json(res, 200, movies);
          return json(res, 200, { movies: movies.length, frames: movies.reduce((sum, m) => sum + m.frames.length, 0) });
        } catch (error) {
          logDatabaseError('Catalog query failed:', error);
          return json(res, 503, { error: 'Catalog unavailable' });
        }
      }
      if (path === '/api/leaderboard' && req.method === 'GET') {
        const mode = url.searchParams.get('mode') ?? CLASSIC_MODE.id;
        if (!isGameMode(mode)) return json(res, 400, { error: 'Некорректный режим.' });
        const all = url.searchParams.get('all') === '1';
        if (!all && url.searchParams.has('page')) {
          const requestedPage = Number(url.searchParams.get('page'));
          if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) return json(res, 400, { error: 'Некорректная страница.' });
          const page = Math.min(requestedPage, Math.ceil(LEADERBOARD_LIMIT / PAGE_SIZE));
          const result = store.listPage
            ? await store.listPage(page, mode)
            : paginateResults(rankResults(await store.list(mode)), page);
          return json(res, 200, {
            ...result,
            ...(url.searchParams.has('mode') ? { gameMode: mode } : {}),
            entries: result.entries.map(entry => leaderboardEntry(entry, mode))
          });
        }
        const entries = rankResults(await store.list(mode)).slice(0, LEADERBOARD_LIMIT);
        const publicEntries = entries.map(entry => leaderboardEntry(entry, mode));
        return json(res, 200, all
          ? { entries: publicEntries, gameMode: mode, page: 1, pages: 1 }
          : publicEntries);
      }
      if (path === '/api/results' && req.method === 'POST') {
        if (!legacyApi) return json(res, 410, { code: 'SESSION_REQUIRED' });
        let result;
        try { result = validateResult(await readJson(req)); }
        catch { return json(res, 400, { code: 'INVALID_RESULT', error: 'Некорректный результат.' }); }
        await store.add(result);
        if (url.searchParams.get('includePlace') === '1') {
          const entries = rankResults(await store.list(result.mode));
          return json(res, 201, { saved: true, place: topTenPlace(entries, result.id) });
        }
        return json(res, 201, { saved: true });
      }
      if (path.startsWith('/api/')) return json(res, 404, { error: 'Не найдено.' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Метод не поддерживается.' });
      const relative = path === '/' ? 'index.html' : path.slice(1);
      const allowed = /^(index\.html|styles\.css|game\.js|rules\.js|movies\.js|src\/[\w-]+\.(js|css)|images\/[\w/-]+\.(jpg|png|webp))$/.test(relative);
      const file = resolve(root, relative);
      if (!allowed || (!legacyApi && relative === 'movies.js') || !file.startsWith(resolve(root) + sep) || !types[extname(file)]) return json(res, 404, { error: 'Не найдено.' });
      let content;
      try { content = await readFile(file); }
      catch { return json(res, 404, { error: 'Не найдено.' }); }
      res.writeHead(200, { 'Content-Type': types[extname(file)], 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch (error) {
      logDatabaseError('Server request failed:', error);
      if (!res.headersSent) json(res, 500, { error: 'Ошибка сервера.' });
      else res.end();
    }
  });
  server.once('close', () => {
    sessions.close();
    limiter.close();
    if (pool) void store.close().catch(error => logDatabaseError('PostgreSQL pool shutdown failed:', error));
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadLocalEnv();
  if (process.env.RENDER && !process.env.DATABASE_URL) {
    throw new Error('Для общего рейтинга на Render требуется DATABASE_URL.');
  }
  const port = Number(process.env.PORT || 8000);
  createAppServer({ databaseUrl: process.env.DATABASE_URL }).listen(port, () => console.log('Cinebattle: http://localhost:' + port));
}
