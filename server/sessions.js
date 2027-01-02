import { createHash, randomBytes } from 'node:crypto';
import { Game, GameError, prepareCatalog, gameClock } from './game.js';
import { sealFrame } from './frame-delivery.js';
import { openJournal } from './session-journal.js';
import { rankResults, topTenPlace } from '../src/rank-results.js';

const idleMs = 30 * 60_000;
const receiptMs = 24 * 60 * 60_000;
const digest = value => createHash('sha256').update(value).digest('hex');
const sessionKey = token => typeof token === 'string' ? digest(token) : '';

export function createSessions(getCatalog, store, options = {}) {
  const games = new Map(), receipts = new Map();
  const confirmations = new Map();
  const now = options.now ?? gameClock;
  const journal = options.journalPath ? openJournal(options.journalPath) : null;
  let closed = false, recovering;
  let cached, expires = 0;
  function catalog() {
    if (!cached || now() >= expires) {
      expires = now() + 10 * 60_000;
      cached = Promise.resolve().then(() => getCatalog?.()).then(prepareCatalog)
        .catch(() => { cached = null; throw new GameError(503, 'CATALOG_UNAVAILABLE'); });
    }
    return cached;
  }

  function checkpoint(session) {
    if (!journal || closed) return;
    const { game, version, until, last, extra, activeView, timedOut } = session;
    journal.put('game', session.key, { game: game.snapshot(), version, until, last, extra, activeView, timedOut });
  }

  async function restore() {
    journal.expire(now());
    const saved = journal.entries('game');
    const pool = saved.length ? await catalog() : null;
    if (closed) return;
    for (const [id, entry] of journal.entries('done')) confirmations.set(id, entry);
    for (const [id, entry] of journal.entries('pending')) receipts.set(id, { ...entry, recovered: true });
    for (const [key, row] of saved) {
      let game;
      try { game = Game.restore(row.game, pool, options); }
      catch (error) {
        if (!(error instanceof GameError) || error.message !== 'CATALOG_CHANGED') throw error;
        journal.remove('game', key);
        continue;
      }
      const session = { ...row, key, game };
      games.set(key, session);
      if (game.result) {
        const id = game.result.id;
        session.receipt = Promise.resolve(confirmations.get(id)?.saved ?? { id, saved: false });
      } else if (game.phase === 'active') arm(session);
    }
    for (const entry of receipts.values()) void save(entry);
  }

  function recover() {
    return recovering ??= restore().catch(error => { recovering = null; throw error; });
  }

  // The result is generated exactly once, including its database id. Retries
  // can only persist that same record, never a score supplied by a browser.
  async function save(entry) {
    if (entry.saved) return entry.saved;
    if (!entry.writing) {
      entry.writing = (async () => {
        const { result } = entry;
        try {
          await store.add(result);
          const ranked = rankResults(await store.list(result.mode));
          entry.saved = { saved: true, place: topTenPlace(ranked, result.id) };
          const confirmation = { saved: entry.saved, until: entry.retryAt || entry.recovered ? entry.until : now() + 5 * 60_000 };
          if (!closed) journal?.transaction(() => {
            journal.put('done', result.id, confirmation);
            journal.remove('pending', result.id);
          });
          confirmations.set(result.id, confirmation);
          receipts.delete(result.id);
          return entry.saved;
        } catch {
          entry.saved = null;
          entry.retryAt = now() + 30_000;
          return { saved: false, id: result.id };
        }
      })().finally(() => { entry.writing = null; });
    }
    return entry.writing;
  }

  function remove(key, session) {
    clearTimeout(session.timer);
    if (!closed) journal?.remove('game', key);
    games.delete(key);
  }

  function persist(session) {
    const { result } = session.game;
    if (!result || session.receipt) return checkpoint(session);
    const entry = { result, until: now() + receiptMs };
    session.until = now() + 5 * 60_000;
    journal?.transaction(() => {
      checkpoint(session);
      journal.put('pending', result.id, { result, until: entry.until });
    });
    receipts.set(result.id, entry);
    session.receipt = save(entry);
  }

  // A background tab may suspend animation frames. Resolve once on the
  // server and deliver that outcome on the client's next submission.
  function arm(session) {
    const { game } = session;
    clearTimeout(session.timer);
    const remaining = game.durationMs - (now() - game.started);
    if (remaining > 0) {
      session.timer = setTimeout(() => arm(session), Math.ceil(remaining)).unref();
    } else {
      session.timedOut = game.act({ action: 'timeout' });
      persist(session);
    }
  }

  function expire() {
    for (const [key, session] of games) {
      if (session.until <= now()) remove(key, session);
    }
    for (const [id, entry] of receipts) {
      if (entry.until <= now()) receipts.delete(id);
      else if (entry.retryAt <= now()) void save(entry);
    }
    for (const [id, entry] of confirmations) if (entry.until <= now()) confirmations.delete(id);
    journal?.expire(now());
  }
  const sweep = setInterval(expire, 30_000).unref();
  if (journal) void recover().catch(() => console.error('Game recovery deferred until next request'));

  async function start(input) {
    if (journal) await recover();
    const pool = await catalog();
    if (games.size >= 1000 || receipts.size >= 1000) throw new GameError(503, 'BUSY');
    const game = new Game(input, pool, options);
    const token = randomBytes(32).toString('hex');
    const key = sessionKey(token);
    const session = { key, game, version: 0, until: now() + idleMs };
    checkpoint(session);
    games.set(key, session);
    return { token, version: 0, ...game.view() };
  }

  async function frame({ token, version }) {
    if (journal) await recover();
    const key = sessionKey(token);
    const session = games.get(key);
    if (!session || session.until <= now()) throw new GameError(410, 'SESSION_EXPIRED');
    if (!options.loadImage || !['frame', 'revealed'].includes(session.game.phase) || version !== session.version) {
      throw new GameError(409, 'WRONG_PHASE');
    }
    return session.loading ??= sealFrame(session.game, options.loadImage).then(packet => {
      if (games.get(key) !== session || session.version !== version) throw new GameError(409, 'STALE_ACTION');
      checkpoint(session);
      return packet;
    }).finally(() => { session.loading = null; });
  }

  async function act(input) {
    if (journal) await recover();
    const { token, version, action } = input;
    const key = sessionKey(token);
    const session = games.get(key);
    if (!session || session.until <= now()) throw new GameError(410, 'SESSION_EXPIRED');
    if (action === 'cancel') {
      remove(key, session);
      return { cancelled: true };
    }
    const { game } = session;
    if (session.loading) throw new GameError(409, 'FRAME_LOADING');
    const signature = digest(JSON.stringify(input));
    if (version === session.version) {
      // No await before the version changes. Concurrent duplicates see the
      // same outcome, including while the database insert is in flight.
      if (session.timedOut) {
        if (!['answer', 'skip', 'timeout'].includes(action)) throw new GameError(409, 'WRONG_PHASE');
        session.extra = session.timedOut;
        session.timedOut = null;
      } else {
        session.extra = game.act(input);
      }
      session.version++;
      session.last = signature;
      session.until = now() + (game.result ? 5 * 60_000 : idleMs);
      clearTimeout(session.timer);
      if (game.phase === 'active') {
        session.activeView = game.view();
        arm(session);
      } else session.activeView = null;
      persist(session);
    } else if (session.last !== signature) {
      throw new GameError(409, 'STALE_ACTION');
    }
    if (session.timedOut) return { version: session.version, ...session.activeView, remainingMs: 0 };
    const response = { version: session.version, ...game.view(), ...session.extra };
    if (session.receipt) response.receipt = confirmations.get(game.result.id)?.saved ?? await session.receipt;
    return response;
  }

  async function retry({ id }) {
    if (journal) await recover();
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw new GameError(400, 'INVALID_ID');
    if (confirmations.has(id)) return confirmations.get(id).saved;
    const entry = receipts.get(id);
    if (entry) return save(entry);
    for (const session of games.values()) {
      if (session.game.result?.id === id && session.receipt) return session.receipt;
    }
    throw new GameError(410, 'RECEIPT_EXPIRED');
  }
  function close() {
    closed = true;
    clearInterval(sweep);
    for (const [key, session] of games) remove(key, session);
    receipts.clear();
    confirmations.clear();
    journal?.close();
  }
  return { start, act, frame, retry, close };
}
