// Keep operators that distinguish numeric titles such as 1+1 and 1-1.
const titleTokens = /[\p{L}\p{M}\p{N}]+|[+×÷=]|(?<=\p{Nd})\s*[-−–—:.,/]\s*(?=\p{Nd})/gu;
const romanNumber = /^(?=[mdclxvi]+$)m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;

export function normalize(value) {
  if (typeof value !== 'string') return '';
  const tokens = value.replace(/№\s*(?=\p{Nd})/gu, ' ').normalize('NFKC').toLowerCase()
    .replace(/ё/g, 'е').replace(/(?<=\p{L})['’ʼ](?=\p{L})/gu, '').match(titleTokens) ?? [];
  return tokens.map(token => token.trim().replace(/[−–—]/g, '-')).join(' ');
}

export function movieTitles(movie) {
  return new Set([movie.title, ...(movie.aliases ?? [])].map(normalize).filter(Boolean));
}

function typoPattern(title) {
  const words = title.split(' ').map(word => {
    const letters = Array.from(word);
    const editable = letters.length >= 4 && /^[\p{L}\p{M}]+$/u.test(word) && !romanNumber.test(word);
    return { word, letters, editable };
  });
  return {
    words,
    key: words.map(({ word, editable }) => editable ? '*' : word).join(' '),
    letterCount: words.reduce((count, { word }) => count + (word.match(/\p{L}/gu)?.length ?? 0), 0)
  };
}

function oneEdit(a, b) {
  let first = 0;
  while (first < a.length && a[first] === b[first]) first++;
  if (a.length === b.length) {
    const swapped = a[first] === b[first + 1] && a[first + 1] === b[first];
    const tail = first + (swapped ? 2 : 1);
    return a.slice(tail).every((letter, i) => letter === b[tail + i]);
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return long.length === short.length + 1 &&
    short.slice(first).every((letter, i) => letter === long[first + i + 1]);
}

function isTypo(input, expected) {
  const length = Math.min(input.letterCount, expected.letterCount);
  if (length < 8) return false;
  let remaining = length >= 18 ? 2 : 1;
  for (let i = 0; i < input.words.length; i++) {
    const a = input.words[i], b = expected.words[i];
    if (a.word === b.word) continue;
    if (--remaining < 0 || !a.editable || !b.editable ||
        Math.max(a.letters.length, b.letters.length) < 6 || !oneEdit(a.letters, b.letters)) return false;
  }
  return true;
}

export function createAnswerIndex(movies) {
  const exact = new Map();
  for (const movie of movies) {
    for (const title of movieTitles(movie)) {
      const inputs = Number.isInteger(movie.year) ? [title, title + ' ' + movie.year] : [title];
      for (const input of inputs) {
        if (!exact.has(input)) exact.set(input, new Set());
        exact.get(input).add(movie);
      }
    }
  }

  const patterns = new Map();
  for (const [title, owners] of exact) {
    const pattern = typoPattern(title);
    if (pattern.letterCount < 8) continue;
    if (!patterns.has(pattern.key)) patterns.set(pattern.key, []);
    patterns.get(pattern.key).push({ title, owners, pattern });
  }

  function typoOwners(input) {
    const guess = typoPattern(input);
    const owners = new Set();
    for (const candidate of patterns.get(guess.key) ?? []) {
      if (candidate.title !== input && isTypo(guess, candidate.pattern)) {
        for (const movie of candidate.owners) owners.add(movie);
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
