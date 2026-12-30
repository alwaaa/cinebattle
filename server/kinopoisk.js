import { setTimeout as sleep } from 'node:timers/promises';
import { movies as legacyMovies } from '../movies.js';
import { normalize } from '../src/answer-validation.js';

const BASE = 'https://kinopoiskapiunofficial.tech';
export class ImportStop extends Error {
  constructor(message, kind = 'fatal') {
    super(message);
    this.kind = kind;
  }
}

export function createKinopoiskClient({ key, budget = 450, intervalMs = 250, maxAttempts = 3,
  reserveRequest, fetcher = fetch, wait = sleep }) {
  let requests = 0, remaining = Infinity, lastRequest = 0;
  return {
    get requests() { return requests; },
    async get(path) {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (requests >= budget) throw new ImportStop('Request budget exhausted', 'limit');
        if (remaining <= 0) throw new ImportStop('Kinopoisk request budget exhausted (API remaining quota is zero)', 'limit');
        await wait(Math.max(0, lastRequest + intervalMs - Date.now()));
        if (reserveRequest && !await reserveRequest()) throw new ImportStop('Shared 24-hour request budget exhausted', 'limit');
        requests++;
        remaining--;
        lastRequest = Date.now();
        let response;
        try {
          response = await fetcher(BASE + path, {
            headers: { 'X-API-KEY': key, Accept: 'application/json' },
            redirect: 'error', signal: AbortSignal.timeout(15000)
          });
        } catch {
          if (attempt + 1 === maxAttempts) throw new ImportStop('Kinopoisk network error', 'film');
          await wait(1000 * (attempt + 1));
          continue;
        }
        for (const header of ['x-ratelimit-remaining', 'x-rate-limit-remaining', 'x-daily-limit-remaining']) {
          const value = response.headers.get(header);
          if (value !== null && /^\d+$/.test(value)) remaining = Math.min(remaining, Number(value));
        }
        if (response.ok) {
          let data;
          try { data = await response.json(); }
          catch { throw new ImportStop('Invalid Kinopoisk JSON response', 'film'); }
          if (!object(data)) throw new ImportStop('Unexpected Kinopoisk response', 'film');
          return data;
        }
        await response.body?.cancel().catch(() => {});
        if ([402, 429].includes(response.status)) throw new ImportStop('Kinopoisk quota or rate limit (HTTP ' + response.status + '); retry later', 'limit');
        if ([401, 403].includes(response.status)) throw new ImportStop('Kinopoisk API key invalid or access denied (HTTP ' + response.status + ')');
        if (response.status === 404) return null;
        if (response.status >= 500 && attempt + 1 < maxAttempts) {
          await wait(1000 * (attempt + 1));
          continue;
        }
        const kind = response.status === 400 || response.status >= 500 ? 'film' : 'fatal';
        throw new ImportStop('Kinopoisk HTTP ' + response.status, kind);
      }
    }
  };
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string' && value.isWellFormed() &&
  !value.includes('\0') && value.trim() ? value.trim() : null;
const rating = value => typeof value === 'number' && value >= 0 && value <= 10 ? value : null;
const excluded = new Set(['документальный', 'короткометражка', 'короткометражный', 'реальное тв', 'ток-шоу', 'концерт', 'новости']);

function validFilm(film) {
  return object(film) && Number.isInteger(film.kinopoiskId) && film.kinopoiskId > 0 &&
    film.kinopoiskId <= 2 ** 31 - 1 && string(film.type) && string(film.nameRu) &&
    Number.isInteger(film.year) && film.year > 0 && film.year <= 2 ** 31 - 1 &&
    (film.ratingKinopoisk == null || rating(film.ratingKinopoisk) !== null);
}

export function mapFilm(film, { fromYear = 1980, toYear = new Date().getFullYear(), minRating = 6 } = {}, issue = () => {}) {
  if (!validFilm(film)) return null;
  return mapValidFilm(film, { fromYear, toYear, minRating }, issue);
}

function mapValidFilm(film, { fromYear, toYear, minRating }, issue) {
  const title = string(film.nameRu), original = string(film.nameOriginal), english = string(film.nameEn);
  if (film.genres != null && !Array.isArray(film.genres)) issue('invalid genres list');
  const genres = [];
  for (const entry of Array.isArray(film.genres) ? film.genres : []) {
    const genre = object(entry) && string(entry.genre);
    if (genre) genres.push(genre);
    else issue('invalid genre');
  }
  if (film.type !== 'FILM' ||
      film.year < fromYear || film.year > toYear || genres.some(g => excluded.has(g.toLowerCase())) ||
      (rating(film.ratingKinopoisk) ?? 0) < minRating) return null;
  const names = [title, original, english].filter(Boolean);
  // Preserve custom aliases from the previous catalog for the matching film/year.
  const normalizedNames = new Set(names.map(normalize));
  const legacyMatches = legacyMovies.filter(m => m.year === film.year &&
    [m.title, ...m.aliases].some(alias => normalizedNames.has(normalize(alias))));
  const legacy = legacyMatches.length === 1 ? legacyMatches[0] : null;
  return {
    kinopoiskId: film.kinopoiskId, title, original, english, year: film.year,
    aliases: [...new Set([...names, ...(legacy?.aliases ?? [])])],
    ratingKinopoisk: rating(film.ratingKinopoisk), ratingImdb: rating(film.ratingImdb), genres
  };
}

function httpsUrl(value) {
  if (!string(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.hostname !== new URL(BASE).hostname ? url.href : null;
  } catch { return null; }
}

export function mapFrames(items, issue = () => {}) {
  const seen = new Set();
  return items.flatMap(item => {
    const url = object(item) && httpsUrl(item.imageUrl);
    if (!url) {
      issue('invalid still');
      return [];
    }
    if (seen.has(url)) return [];
    seen.add(url);
    const preview = httpsUrl(item.previewUrl);
    if (item.previewUrl != null && !preview) issue('invalid still preview');
    return [{ url, preview }];
  });
}

// Validate HTTP availability and MIME without writing files or retaining image bytes.
export async function verifyFrame(url, fetcher = fetch) {
  try {
    let response = await fetcher(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
    if ([403, 405, 501].includes(response.status) || (response.ok && !response.headers.get('content-type'))) {
      await response.body?.cancel().catch(() => {});
      response = await fetcher(url, { headers: { Range: 'bytes=0-1023' }, signal: AbortSignal.timeout(8000) });
    }
    const valid = response.ok && /^image\/(jpeg|png|webp|avif|gif)(?:;|$)/i.test(response.headers.get('content-type') ?? '');
    await response.body?.cancel().catch(() => {});
    return valid;
  } catch { return false; }
}

export async function importCatalog({ api, ids, existingIds = ids, save, verify = verifyFrame, target = 100,
  framesPerFilm = 5, fromYear = 1980, toYear = new Date().getFullYear(), minRating = 6, maxPages = 20 }) {
  const initialRequests = api.requests;
  const stats = { requests: 0, found: 0, imported: 0, skipped: 0, frames: 0, errors: 0, reasons: {}, issues: {}, total: ids.size };
  const skip = reason => {
    stats.skipped++;
    stats.reasons[reason] = (stats.reasons[reason] ?? 0) + 1;
  };
  const issue = reason => { stats.issues[reason] = (stats.issues[reason] ?? 0) + 1; };
  const seen = new Set();
  // Start with the popular films across the requested years. If the API's
  // result window is exhausted, search smaller, disjoint year ranges.
  const ranges = [{ from: fromYear, to: toYear }];
  try {
    for (const range of ranges) {
      if (ids.size >= target) break;
      let foundCandidates = false;
      for (let page = 1; page <= maxPages && ids.size < target; page++) {
        const query = new URLSearchParams({ type: 'FILM', order: 'NUM_VOTE', yearFrom: range.from,
          yearTo: range.to, ratingFrom: minRating, ratingTo: 10, page });
        const result = await api.get('/api/v2.2/films?' + query);
        if (!Array.isArray(result?.items)) throw new ImportStop('Unexpected films response');
        if (!result.items.length) break;
        foundCandidates = true;
        for (const film of result.items) {
          if (ids.size >= target) break;
          stats.found++;
          if (!validFilm(film)) { skip('invalid film'); continue; }
          const id = film.kinopoiskId;
          if (ids.has(id) || existingIds.has(id) || seen.has(id)) { skip('already imported or seen'); continue; }
          const movie = mapValidFilm(film, { fromYear, toYear, minRating }, issue);
          if (!movie) { seen.add(id); skip('film filters'); continue; }
          if (movie.year < range.from || movie.year > range.to) { skip('film filters'); continue; }
          seen.add(id);
          const images = await api.get('/api/v2.2/films/' + id + '/images?type=STILL&page=1');
          if (images !== null && !Array.isArray(images?.items)) throw new ImportStop('Unexpected images response');
          const frames = [];
          for (const frame of mapFrames(images?.items ?? [], issue)) {
            if (frames.length >= framesPerFilm) break;
            if (await verify(frame.url)) frames.push(frame);
          }
          if (!frames.length) { skip('no reachable stills'); continue; }
          const saved = await save(movie, frames);
          for (const existing of saved.ids) ids.add(existing);
          if (!saved.saved) { skip('already imported or target reached'); continue; }
          stats.imported++;
          stats.frames += frames.length;
        }
        if (Number.isInteger(result.totalPages) && page >= result.totalPages) break;
      }
      if (ids.size < target && foundCandidates && range.from < range.to) {
        const middle = Math.floor((range.from + range.to) / 2);
        ranges.push({ from: range.from, to: middle }, { from: middle + 1, to: range.to });
      }
    }
  } catch (error) {
    stats.errors++;
    stats.stopped = error instanceof ImportStop ? error.message : 'Storage or unexpected error';
  }
  stats.requests = api.requests - initialRequests;
  stats.total = ids.size;
  if (ids.size < target && !stats.stopped) stats.stopped = 'Candidate pages exhausted';
  return stats;
}
