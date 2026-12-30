import { apiBase } from './api-base.js';
import { createAnswerIndex } from './answer-validation.js';
import { CLASSIC_MODE } from './classic-mode.js';
import { RULES, shuffled } from '../rules.js';

export async function fetchMovies({ location = window.location, fetcher = fetch, signal } = {}) {
  const response = await fetcher(apiBase(location) + '/api/movies', { signal });
  if (!response.ok) throw new Error('Catalog unavailable');
  const movies = await response.json();
  if (!Array.isArray(movies) || movies.length < RULES.rounds) throw new Error('Catalog unavailable');
  return movies;
}

export function loadFrame(url, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    const timer = setTimeout(fail, 18000);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
      image.onload = null;
      image.onerror = null;
    }
    function fail() {
      cleanup();
      image.removeAttribute('src');
      reject(new Error('Frame unavailable'));
    }
    image.onload = () => {
      if (!image.naturalWidth) return fail();
      cleanup();
      // Retain the loaded DOM image so presenting it won't issue another request.
      resolve(image);
    };
    image.onerror = fail;
    image.referrerPolicy = 'no-referrer';
    signal.addEventListener('abort', fail, { once: true });
    image.src = url;
  });
}

function uniqueMovies(movies) {
  const moviesById = new Map();
  for (const movie of movies) {
    const existing = moviesById.get(movie.kinopoiskId);
    moviesById.set(movie.kinopoiskId, existing
      ? {
          ...existing,
          aliases: [...new Set([...(existing.aliases ?? []), movie.title, ...(movie.aliases ?? [])])],
          frames: [...new Set([...existing.frames, ...movie.frames])]
        }
      : movie);
  }
  return [...moviesById.values()];
}

async function prepareFrame(movie, signal, loader) {
  for (const url of shuffled(movie.frames)) {
    signal.throwIfAborted();
    try { return { ...movie, image: await loader(url, signal) }; }
    catch { /* Try another still before replacing the film. */ }
  }
  signal.throwIfAborted();
  return null;
}

export async function prepareRounds(movies, signal, loader = loadFrame, count = RULES.rounds) {
  return prepareUniqueRounds(uniqueMovies(movies), signal, loader, count);
}

async function prepareUniqueRounds(films, signal, loader, count) {
  const candidates = shuffled(films);
  if (candidates.length < count) throw new Error('Insufficient unique films');
  const selected = candidates.splice(0, count);
  const rounds = await Promise.all(selected.map(async movie => {
    let round = await prepareFrame(movie, signal, loader);
    while (!round && candidates.length) round = await prepareFrame(candidates.pop(), signal, loader);
    return round;
  }));
  if (rounds.length < count || rounds.some(round => !round)) throw new Error('Insufficient reachable frames');
  return rounds;
}

function playableFilms(catalog) {
  // The answer index identifies owners by object identity, so merge IDs first.
  const movies = uniqueMovies(catalog);
  const answers = createAnswerIndex(movies);
  return movies.map(movie => ({
    ...movie,
    classifyAnswer: value => answers.classify(value, movie),
    acceptsAnswer: value => answers.matches(value, movie)
  }));
}

export async function createClassicRoundSource(movies, signal, loader = loadFrame) {
  const rounds = await prepareUniqueRounds(playableFilms(movies), signal, loader, CLASSIC_MODE.rounds);
  const prepared = rounds.values();
  return {
    nextRound() {
      return prepared.next().value;
    }
  };
}

const bufferSize = 2;
const maxFilmsPerSearch = 8;

export function createEndlessRoundSource(movies, signal, loader = loadFrame) {
  const films = playableFilms(movies);
  if (!films.length) throw new Error('Insufficient unique films');
  let candidates = [];
  let cursor = 0;
  const ready = [];
  let loading, failure;

  async function search() {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
    for (let attempt = 0; attempt < Math.min(films.length, maxFilmsPerSearch); attempt++) {
      deadline.throwIfAborted();
      if (cursor === candidates.length) {
        candidates = shuffled(films);
        cursor = 0;
      }
      const round = await prepareFrame(candidates[cursor++], deadline, loader);
      signal.throwIfAborted();
      if (round) return round;
    }
    throw new Error('No reachable frames');
  }

  function fill() {
    if (loading || failure || signal.aborted || ready.length >= bufferSize) return;
    loading = search().then(round => {
      if (!signal.aborted) ready.push(round);
    }, error => {
      failure = error;
    }).finally(() => {
      loading = undefined;
      fill();
    });
  }

  function takeReady() {
    const round = ready.shift();
    fill();
    return round;
  }

  async function waitForRound() {
    if (loading) await loading;
    signal.throwIfAborted();
    if (!ready.length && failure) {
      const error = failure;
      failure = undefined;
      throw error;
    }
    return takeReady();
  }

  signal.addEventListener('abort', () => { ready.length = 0; }, { once: true });
  fill();
  return {
    nextRound() {
      signal.throwIfAborted();
      fill();
      return ready.length ? takeReady() : waitForRound();
    }
  };
}
