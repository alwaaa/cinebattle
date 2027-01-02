import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server/index.js';
import { createKinopoiskClient, importCatalog, mapFilm, mapFrames, verifyFrame } from '../server/kinopoisk.js';
import { listCatalog, saveMovie, migrateCatalog } from '../server/catalog-store.js';
import { enrichKinopoiskVotes } from '../server/kinopoisk-votes.js';
import { createClassicRoundSource, fetchMovies, prepareRounds } from '../src/movie-catalog.js';
import { apiBase } from '../src/api-base.js';
import { matchesMovie } from '../rules.js';

const film = id => ({ kinopoiskId: id, type: 'FILM', nameRu: 'Film ' + id, nameOriginal: 'Original ' + id,
  year: 2000, ratingKinopoisk: 8, ratingImdb: 7, genres: [{ genre: 'драма' }] });
const still = id => ({ imageUrl: 'https://example.test/' + id + '.jpg', previewUrl: 'https://example.test/p/' + id + '.jpg' });
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const mockApi = fetcher => createKinopoiskClient({ key: 'test-secret', intervalMs: 0, fetcher, wait: async () => {} });

test('filter films and keep existing alias normalization', () => {
  const mapped = mapFilm({ ...film(1), nameRu: 'Интерстеллар', nameOriginal: 'Interstellar', year: 2014 });
  assert.ok(matchesMovie('INTERSTELLAR 2014', mapped));
  assert.ok(matchesMovie('Интерстелар', mapped));
  assert.equal(mapFilm({ ...film(2), type: 'TV_SERIES' }), null);
  assert.equal(mapFilm({ ...film(2), genres: [{ genre: 'документальный' }] }), null);
  assert.equal(mapFilm({ ...film(2), nameRu: null }), null);
  assert.equal(mapFilm({ ...film(2), year: 1979 }), null);
  assert.equal(mapFilm({ ...film(2), ratingKinopoisk: 5 }), null);
});

test('frames are unique HTTPS URLs and MIME checked without retaining bytes', async () => {
  assert.deepEqual(mapFrames([still(1), still(1), { imageUrl: 'http://example.test' }]),
    [{ url: still(1).imageUrl, preview: still(1).previewUrl }]);
  assert.equal(await verifyFrame(still(1).imageUrl, async () => new Response(null, { headers: { 'content-type': 'image/jpeg' } })), true);
  assert.equal(await verifyFrame(still(1).imageUrl, async () => new Response(null, { headers: { 'content-type': 'text/html' } })), false);
  assert.equal(await verifyFrame(still(1).imageUrl, async () => { throw Error('offline'); }), false);
  const methods = [];
  assert.equal(await verifyFrame(still(1).imageUrl, async (_, options) => {
    methods.push(options.method ?? 'GET');
    return methods.length === 1 ? new Response(null, { status: 405 }) :
      new Response(null, { status: 206, headers: { 'content-type': 'image/webp' } });
  }), true);
  assert.deepEqual(methods, ['HEAD','GET']);
});

test('mock import reaches exactly 100 unique films, skips no-still and duplicate films, then no-ops', async () => {
  const ids = new Set(), records = new Map(), calls = [];
  const api = mockApi(async (url, options) => {
    calls.push(url);
    assert.equal(options.headers['X-API-KEY'], 'test-secret');
    const parsed = new URL(url);
    if (parsed.pathname.endsWith('/films')) {
      assert.equal(parsed.searchParams.get('order'), 'NUM_VOTE');
      const start = (Number(parsed.searchParams.get('page')) - 1) * 20 + 1;
      return json({ totalPages: 7, items: Array.from({ length: 20 }, (_, i) => film(start + i)) });
    }
    assert.equal(parsed.searchParams.get('type'), 'STILL');
    const id = Number(parsed.pathname.split('/')[4]);
    return json({ items: id === 1 ? [] : [still(id), still(id), still(id + 1000)] });
  });
  const save = async (movie, frames) => {
    assert.ok(!records.has(movie.kinopoiskId));
    records.set(movie.kinopoiskId, frames);
    return { saved: true, ids: new Set(records.keys()) };
  };
  const stats = await importCatalog({ api, ids, save, verify: async () => true });
  assert.equal(stats.total, 100);
  assert.equal(stats.imported, 100);
  assert.equal(stats.frames, 200);
  assert.equal(stats.reasons['no reachable stills'], 1);
  assert.equal(stats.requests, 107);
  const repeat = await importCatalog({ api, ids, save, verify: async () => true });
  assert.equal(repeat.imported, 0);
  assert.equal(repeat.requests, 0);
  assert.equal(calls.length, 107);
});

test('malformed films, genres and stills are counted without interrupting the import', async () => {
  const saved = [];
  const api = mockApi(async url => {
    if (url.includes('/films?')) return json({ totalPages: 1, items: [
      null, 123, [], {}, film(2 ** 31), { ...film(2), nameRu: 'bad\0title' },
      { ...film(3), year: '2000' }, { ...film(4), ratingKinopoisk: '8' },
      { ...film(2), genres: [null, 1, {}, { genre: 3 }, { genre: 'драма' }] },
      { ...film(3), genres: 'драма' }
    ] });
    if (url.includes('/3/images')) return json({ items: [null] });
    return json({
      items: [null, {}, false, { imageUrl: ['https://example.test/a.jpg'] },
        { ...still(2), previewUrl: true }]
    });
  });
  const stats = await importCatalog({
    api, fromYear: 2000, toYear: 2000, ids: new Set(),
    verify: async url => url === still(2).imageUrl,
    save: async (movie, frames) => {
      saved.push({ movie, frames });
      return { saved: true, ids: new Set([movie.kinopoiskId]) };
    }
  });
  assert.equal(stats.imported, 1);
  assert.equal(stats.errors, 0);
  assert.deepEqual(stats.reasons, { 'invalid film': 8, 'no reachable stills': 1 });
  assert.deepEqual(stats.issues, {
    'invalid genre': 4, 'invalid still': 5, 'invalid still preview': 1, 'invalid genres list': 1
  });
  assert.deepEqual(saved[0].movie.genres, ['драма']);
  assert.deepEqual(saved[0].frames, [{ url: still(2).imageUrl, preview: null }]);
});

test('broken response envelopes are systemic errors, while a missing stills resource is skipped', async () => {
  for (const [images, reason] of [[json(null), 'Unexpected Kinopoisk response'], [json({ items: {} }), 'Unexpected images response']]) {
    const api = mockApi(async url => url.includes('/films?') ? json({ items: [film(1)] }) : images);
    const stats = await importCatalog({ api, ids: new Set(), save: () => assert.fail() });
    assert.equal(stats.errors, 1);
    assert.equal(stats.skipped, 0);
    assert.equal(stats.stopped, reason);
  }
  const api = mockApi(async url => url.includes('/films?')
    ? json({ totalPages: 1, items: [film(1)] }) : json({}, 404));
  const stats = await importCatalog({
    api, fromYear: 2000, toYear: 2000, ids: new Set(), save: () => assert.fail()
  });
  assert.equal(stats.errors, 0);
  assert.equal(stats.reasons['no reachable stills'], 1);
});

test('request budget, HTTP quota, remaining quota and network retry', async () => {
  const budget = createKinopoiskClient({ key: 'test', budget: 1, intervalMs: 0, fetcher: async () => json({}) });
  await budget.get('/test');
  await assert.rejects(budget.get('/test'), /budget exhausted/);
  const rate = mockApi(async () => json({}, 429));
  await assert.rejects(rate.get('/test'), /429/);
  assert.equal(rate.requests, 1);
  const remaining = mockApi(async () => json({}, 200, { 'x-ratelimit-remaining': '0' }));
  await remaining.get('/test');
  await assert.rejects(remaining.get('/test'), /budget exhausted/);
  const offline = mockApi(async () => { throw Error('offline'); });
  await assert.rejects(offline.get('/test'), /network error/);
  assert.equal(offline.requests, 3);
});

test('import retries and vote lookups consume the same quota before sending each request', async () => {
  let reserved = 498;
  const reserveRequest = async () => {
    if (reserved === 500) return false;
    reserved++;
    return true;
  };
  const attempts = [];
  const options = { key: 'test', reserveRequest, intervalMs: 0, wait: async () => {},
    fetcher: async () => {
      attempts.push(reserved);
      throw Error('offline');
    } };
  const importer = createKinopoiskClient(options);
  const votes = createKinopoiskClient({ ...options, maxAttempts: 1 });
  await assert.rejects(importer.get('/api/v2.2/films'), /Shared 24-hour request budget exhausted/);
  await assert.rejects(votes.get('/api/v2.2/films/1'), /Shared 24-hour request budget exhausted/);
  assert.deepEqual(attempts, [499, 500]);
  assert.equal(importer.requests, 2);
  assert.equal(votes.requests, 0);
});

test('vote enrichment writes zero, keeps failed rows pending and skips saved movies on restart', async () => {
  const movies = new Map(Array.from({ length: 5 }, (_, i) => [i + 1, null]));
  const failures = new Set();
  const db = { query: async (sql, [id, value] = []) => {
    if (sql.includes('AS total')) return { rows: [{ total: 5, filled: [...movies.values()].filter(v => v !== null).length }] };
    if (sql.includes('SELECT m.id')) {
      const pending = [...movies.keys()].filter(key => movies.get(key) === null);
      pending.sort((a, b) => Number(failures.has(a)) - Number(failures.has(b)));
      return { rows: pending.slice(0, id).map(key => ({ id: key })) };
    }
    if (sql.includes('FOR UPDATE')) return { rows: [{ kinopoisk_id: id, title_ru: 'Film ' + id }] };
    if (sql.startsWith('UPDATE movies')) movies.set(id, value);
    if (sql.includes('INSERT INTO kinopoisk_vote_failures')) failures.add(id);
    if (sql.includes('DELETE FROM kinopoisk_vote_failures')) failures.delete(id);
  } };
  const attempts = [];
  let retry = false;
  const run = () => enrichKinopoiskVotes({ db, budget: 5, log: () => {},
    api: createKinopoiskClient({ key: 'test', maxAttempts: 1, intervalMs: 0, budget: 5,
      fetcher: async url => {
        const id = Number(url.split('/').at(-1));
        attempts.push(id);
        if (!retry && id === 4) return json({}, 404);
        if (!retry && id === 5) throw Error('offline');
        return json({ kinopoiskId: id, ratingKinopoiskVoteCount: retry ? 1 : [0, 1000000, null][id - 1] });
      } }) });
  const first = await run();
  assert.deepEqual([...movies.values()], [0, 1000000, null, null, null]);
  assert.deepEqual([first.requests, first.successful, first.failed], [5, 2, 3]);
  retry = true;
  const resumed = await run();
  assert.deepEqual(attempts, [1, 2, 3, 4, 5, 3, 4, 5]);
  assert.deepEqual([resumed.requests, resumed.successful, resumed.failed], [3, 3, 0]);
  assert.equal(resumed.filled, 5);
});

test('exhausted candidate pages trigger narrower ranges without repeat frame requests', async () => {
  const ids = new Set([1]), existingIds = new Set([1, 9]);
  const ranges = [], imageRequests = [], saved = [];
  const api = mockApi(async url => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith('/films')) {
      const range = [parsed.searchParams.get('yearFrom'), parsed.searchParams.get('yearTo')].join('-');
      ranges.push(range);
      assert.equal(parsed.searchParams.get('page'), '1');
      const items = {
        '2000-2003': [film(1), film(9), film(2)],
        '2000-2001': [film(1), film(2), { ...film(3), year: 2001 }],
        '2002-2003': [{ ...film(4), year: 2002 }, { ...film(5), year: 2003 }]
      }[range];
      assert.ok(items, 'unexpected extra range');
      return json({ totalPages: 1, items });
    }
    const id = Number(parsed.pathname.split('/')[4]);
    imageRequests.push(id);
    return json({ items: id === 2 ? [] : [still(id)] });
  });
  const stats = await importCatalog({ api, ids, existingIds, target: 3, fromYear: 2000, toYear: 2003,
    verify: async () => true, save: async movie => {
      saved.push(movie.kinopoiskId);
      return { saved: true, ids: new Set([1, ...saved]) };
    } });
  assert.deepEqual(ranges, ['2000-2003', '2000-2001', '2002-2003']);
  assert.deepEqual(imageRequests, [2, 3, 4]);
  assert.deepEqual(saved, [3, 4]);
  assert.equal(stats.imported, 2);
  assert.equal(stats.total, 3);
  assert.equal(stats.requests, 6);
});

test('fallback ranges share the original request budget', async () => {
  const api = createKinopoiskClient({ key: 'test', budget: 2, intervalMs: 0,
    fetcher: async () => json({ totalPages: 1, items: [film(1)] }) });
  const stats = await importCatalog({ api, ids: new Set([1]), target: 2, fromYear: 2000, toYear: 2003,
    save: async () => assert.fail('existing film must not be saved') });
  assert.equal(stats.requests, 2);
  assert.equal(stats.total, 1);
  assert.match(stats.stopped, /budget exhausted/);
});

test('interruption leaves saved movies and allows resuming without repeat image requests', async () => {
  const records = new Set();
  const save = async movie => {
    records.add(movie.kinopoiskId);
    return { saved: true, ids: new Set(records) };
  };
  const requests = [];
  const fetcher = async url => {
    requests.push(url);
    if (url.includes('/films?')) return json({ totalPages: 1, items: [film(1), film(1), film(2)] });
    return json({ items: [still(url.includes('/1/') ? 1 : 2)] });
  };
  const first = createKinopoiskClient({ key: 'test', budget: 2, intervalMs: 0, fetcher });
  const a = await importCatalog({ api: first, ids: new Set(), save, target: 2, verify: async () => true });
  assert.equal(a.total, 1);
  assert.match(a.stopped, /budget/);
  const resumed = await importCatalog({ api: mockApi(fetcher), ids: new Set(records), save, target: 2, verify: async () => true });
  assert.equal(resumed.total, 2);
  assert.equal(requests.filter(url => url.includes('/1/images')).length, 1);
});

test('migration and write use catalog tables only, roll back on failure', async () => {
  const queries = [];
  const db = { query: async (sql, params) => {
    queries.push({ sql, params });
    if (sql.includes('game_results')) throw Error('leaderboard touched');
    if (sql.includes('SELECT kinopoisk_id')) return { rows: [] };
    if (sql.includes('RETURNING id')) return { rows: [{ id: '1' }] };
    if (sql.includes('INSERT INTO movie_frames')) throw Error('write failed');
    return { rows: [] };
  } };
  await migrateCatalog(db);
  await migrateCatalog(db);
  assert.match(queries[0].sql, /CREATE TABLE IF NOT EXISTS movies/);
  assert.match(queries[0].sql, /UNIQUE \(movie_id, image_url\)/);
  await assert.rejects(saveMovie(db, mapFilm(film(1)), mapFrames([still(1)]), 100), /write failed/);
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
});

test('an existing inactive movie is not overwritten or reactivated on conflict', async () => {
  const queries = [];
  const db = { query: async sql => {
    queries.push(sql);
    return { rows: [] };
  } };
  const result = await saveMovie(db, mapFilm(film(1)), mapFrames([still(1)]), 100);
  assert.equal(result.saved, false);
  assert.match(queries.find(sql => sql.includes('INSERT INTO movies')), /ON CONFLICT \(kinopoisk_id\) DO NOTHING/);
  assert.ok(!queries.some(sql => sql.includes('INSERT INTO movie_frames')));
  assert.equal(queries.at(-1), 'COMMIT');
});

test('catalog format, active film filtering and frontend endpoint', async () => {
  const movies = Array.from({ length: 11 }, (_, i) => ({ id: String(i), kinopoiskId: i + 1, title: 'Film ' + i,
    year: 2000, aliases: ['Original ' + i], frames: [still(i).imageUrl] }));
  const catalog = await listCatalog({ query: async sql => {
    assert.match(sql, /WHERE m.active AND f.active/);
    return { rows: movies };
  } });
  assert.equal(catalog.length, 11);
  assert.equal(catalog[0].id, undefined);
  assert.equal(catalog[0].kinopoiskId, 1);
  let outage = false;
  const server = createAppServer({ legacyApi: true, catalog: async () => { if (outage) throw Error('db offline'); return catalog; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + server.address().port;
  try {
    const loaded = await fetchMovies({ location: new URL(root), fetcher: (path, opts) => fetch(root + path.slice(1), opts) });
    assert.deepEqual(loaded, catalog);
    const response = await fetch(root + '/api/movies', { headers: { Origin: 'http://127.0.0.1:5500' } });
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5500');
    assert.equal((await fetch(root + '/.env')).status, 404);
    assert.equal((await fetch(root + '/server/kinopoisk.js')).status, 404);
    outage = true;
    assert.equal((await fetch(root + '/api/movies')).status, 503);
  } finally { await new Promise(resolve => server.close(resolve)); }
  assert.equal(apiBase(new URL('https://alwaaa.github.io/cinebattle/')), 'https://cinebattle.onrender.com');
  assert.equal(apiBase(new URL('http://127.0.0.1:5500')), 'http://127.0.0.1:8000');
});

test('the catalog applies maintained aliases to existing and freshly imported rows', async () => {
  const old = { kinopoiskId: 328, title: 'Властелин колец: Братство кольца', year: 2001,
    aliases: ['Властелин колец', 'Братство кольца'], frames: [still(328).imageUrl] };
  const fresh = mapFilm({ ...film(430), nameRu: 'Шрэк', nameOriginal: 'Shrek', year: 2001 });
  const [ring, shrek] = await listCatalog({ query: async () => ({ rows: [old, fresh] }) });
  assert.ok(matchesMovie('Братство кольца', ring));
  assert.ok(!matchesMovie('Властелин колец', ring));
  assert.ok(matchesMovie('Шрек', shrek));
  assert.ok(matchesMovie('Шрэк', shrek));
});

test('preview loads only selected frames and substitutes failed movies without duplicates', async () => {
  const movies = Array.from({ length: 100 }, (_, i) => ({ kinopoiskId: i + 1, title: 'Film', frames: [still(i).imageUrl] }));
  let attempts = 0;
  const rounds = await prepareRounds(movies, new AbortController().signal, async url => {
    attempts++;
    if (attempts === 1) throw Error('bad image');
    return { url };
  });
  assert.equal(rounds.length, 10);
  assert.equal(new Set(rounds.map(m => m.kinopoiskId)).size, 10);
  assert.equal(attempts, 11);
  await assert.rejects(prepareRounds(movies, new AbortController().signal, async () => { throw Error('bad image'); }), /Insufficient/);
});

test('classic source yields ten prepared rounds and checks answers against the whole catalog', async () => {
  const movies = Array.from({ length: 10 }, (_, i) => ({
    kinopoiskId: i + 1,
    title: 'Film ' + i,
    aliases: i === 0 ? ['Shared title'] : [],
    frames: [still(i).imageUrl]
  }));
  const unavailable = { kinopoiskId: 11, title: 'Shared title', frames: [] };
  const signal = new AbortController().signal;
  const loaded = new Map();
  const source = await createClassicRoundSource([...movies, unavailable], signal, async url => {
    const image = { url };
    loaded.set(url, image);
    return image;
  });
  assert.equal(loaded.size, 10);
  const rounds = Array.from({ length: 10 }, () => source.nextRound());
  assert.equal(new Set(rounds.map(round => round.kinopoiskId)).size, 10);
  for (const round of rounds) {
    assert.equal(round.image, loaded.get(round.frames[0]));
    assert.ok(round.acceptsAnswer(round.title));
  }
  assert.ok(!rounds.find(round => round.kinopoiskId === 1).acceptsAnswer('Shared title'));
  assert.equal(source.nextRound(), undefined);
});

test('rounds use one slot per film ID even when duplicate entries have different frames', async () => {
  const movies = Array.from({ length: 10 }, (_, i) => ({
    kinopoiskId: i + 1, title: 'Film', frames: [still(i).imageUrl]
  }));
  const duplicate = { ...movies[0], frames: [still('alternate').imageUrl] };
  const signal = new AbortController().signal;
  const load = async url => {
    if (url === movies[0].frames[0]) throw new Error('bad image');
    return { url };
  };
  await assert.rejects(prepareRounds([...movies.slice(0, 9), duplicate], signal, load), /Insufficient unique films/);
  for (let game = 0; game < 2; game++) {
    const rounds = await prepareRounds([...movies, duplicate], signal, load);
    assert.equal(rounds.length, 10);
    assert.equal(new Set(rounds.map(movie => movie.kinopoiskId)).size, 10);
    assert.equal(rounds.find(movie => movie.kinopoiskId === 1).image.url, duplicate.frames[0]);
  }
});
