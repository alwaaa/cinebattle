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

export async function prepareRounds(movies, signal, loader = loadFrame, count = RULES.rounds) {
  const moviesById = new Map();
  for (const movie of movies) {
    const existing = moviesById.get(movie.kinopoiskId);
    moviesById.set(movie.kinopoiskId, existing
      ? { ...existing, frames: [...new Set([...existing.frames, ...movie.frames])] }
      : movie);
  }
  if (moviesById.size < count) throw new Error('Insufficient unique films');
  const candidates = shuffled(moviesById.values());
  const selected = candidates.splice(0, count);
  async function prepare(movie) {
    for (const url of shuffled(movie.frames)) {
      signal.throwIfAborted();
      try { return { ...movie, image: await loader(url, signal) }; }
      catch { /* Try another still before replacing the film. */ }
    }
    return null;
  }
  const rounds = await Promise.all(selected.map(async movie => {
    let round = await prepare(movie);
    while (!round && candidates.length) round = await prepare(candidates.shift());
    return round;
  }));
  if (rounds.length < count || rounds.some(round => !round)) throw new Error('Insufficient reachable frames');
  return rounds;
}

export async function createClassicRoundSource(movies, signal, loader = loadFrame) {
  const answers = createAnswerIndex(movies);
  const candidates = movies.map(movie => ({
    ...movie,
    acceptsAnswer: value => answers.matches(value, movie)
  }));
  const rounds = await prepareRounds(candidates, signal, loader, CLASSIC_MODE.rounds);
  const prepared = rounds.values();
  return {
    nextRound() {
      return prepared.next().value;
    }
  };
}
