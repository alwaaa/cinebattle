import { typoLimits } from './answer-config.js';

// Keep operators that distinguish numeric titles such as 1+1 and 1-1.
const titleTokens = /[\p{L}\p{M}\p{N}]+|[+×÷=]|(?<=\p{Nd})\s*[-−–—:.,/]\s*(?=\p{Nd})/gu;
const romanNumber = /^(?=[mdclxvi]+$)m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;

export function normalize(value) {
  if (typeof value !== 'string') return '';
  const tokens = value.replace(/№\s*(?=\p{Nd})/gu, ' ').normalize('NFKC').toLowerCase()
    .replace(/[ёэ]/g, 'е').replace(/(?<=\p{L})['’ʼ](?=\p{L})/gu, '').match(titleTokens) ?? [];
  return tokens.map(token => token.trim().replace(/[−–—]/g, '-')).join(' ');
}

export function movieTitles(movie) {
  return new Set([movie.title, ...(movie.aliases ?? [])].map(normalize).filter(Boolean));
}

const maxErrors = Math.max(...typoLimits.map(rule => rule.errors));

function typoPattern(title) {
  const words = title.split(' ');
  // Preserve word boundaries, numbers, Roman numerals and numeric operators.
  const key = words.map(word =>
    /^[\p{L}\p{M}]+$/u.test(word) && !romanNumber.test(word) ? '*' : word
  ).join(' ');
  return { words, key, length: Array.from(words.join('')).length };
}

// Bounded optimal string alignment distance, including adjacent swaps.
function editDistance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous, row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        next[j] = Math.min(next[j], previous[j - 2] + 1);
      }
      best = Math.min(best, next[j]);
    }
    if (best > limit) return limit + 1;
    previous = row;
    row = next;
  }
  return row[b.length];
}

function isTypo(input, expected, remaining) {
  // Avoid accepting fragments like WALL via the WALLE alias, even with a year.
  if (input.length < expected.minInputLength) return false;
  for (let i = 0; i < expected.words.length; i++) {
    if (input.words[i] === expected.words[i]) continue;
    if (!remaining) return false;
    const a = Array.from(input.words[i]), b = Array.from(expected.words[i]);
    const cost = editDistance(a, b, remaining);
    // A long title must not allow replacing an entire short word.
    if (cost > remaining || cost >= Math.max(a.length, b.length)) return false;
    remaining -= cost;
  }
  return true;
}

export function createAnswerIndex(movies) {
  const exact = new Map();
  const patterns = new Map();
  for (const movie of movies) {
    for (const title of movieTitles(movie)) {
      const base = typoPattern(title);
      const limit = typoLimits.find(rule => base.length >= rule.minLength).errors;
      const inputs = Number.isInteger(movie.year) ? [title, title + ' ' + movie.year] : [title];
      for (const input of inputs) {
        if (!exact.has(input)) exact.set(input, new Set());
        exact.get(input).add(movie);
        if (!limit) continue;
        const pattern = input === title ? base : typoPattern(input);
        pattern.minInputLength = 5 + (pattern.length - base.length);
        const key = pattern.key + ':' + pattern.length;
        if (!patterns.has(key)) patterns.set(key, []);
        patterns.get(key).push({ title: input, movie, pattern, limit });
      }
    }
  }

  function typoOwners(input) {
    const guess = typoPattern(input);
    const owners = new Set();
    for (let delta = -maxErrors; delta <= maxErrors; delta++) {
      const key = guess.key + ':' + (guess.length + delta);
      for (const candidate of patterns.get(key) ?? []) {
        if (candidate.title !== input && Math.abs(delta) <= candidate.limit &&
            isTypo(guess, candidate.pattern, candidate.limit)) {
          owners.add(candidate.movie);
        }
      }
    }
    return owners;
  }

  return {
    matches(value, movie) {
      const input = normalize(value);
      if (!input) return false;
      const exactOwners = exact.get(input);
      if (exactOwners) {
        return exactOwners.has(movie) && (exactOwners.size === 1 || input === normalize(movie.title));
      }
      const owners = typoOwners(input);
      return owners.size === 1 && owners.has(movie);
    },
    exact,
    typoOwners
  };
}

// For callers validating an isolated film. Gameplay uses the full catalog index.
export function matchesMovie(value, movie) {
  return createAnswerIndex([movie]).matches(value, movie);
}
