import { createAnswerIndex, movieTitles, normalize } from '../src/answer-validation.js';

const describe = ({ kinopoiskId, title, year, playable }) => ({ kinopoiskId, title, year, playable });

export function auditAnswers(movies) {
  const { exact, typoOwners } = createAnswerIndex(movies);
  const acceptedPrefixes = [];
  const exactConflicts = [];
  const nearbyTitles = [];
  for (const [answer, owners] of exact) {
    if (owners.size > 1) exactConflicts.push({ answer, films: [...owners].map(describe) });
  }
  for (const movie of movies) {
    const titles = movieTitles(movie);
    for (const answer of titles) {
      const others = [...typoOwners(answer)].filter(other => other !== movie);
      if (others.length) nearbyTitles.push({ answer, film: describe(movie), nearby: others.map(describe) });
    }
    const prefixes = new Set();
    for (const title of [movie.title, ...movie.aliases]) {
      const separator = title.indexOf(':');
      if (separator > 0) prefixes.add(normalize(title.slice(0, separator)));
      const numbered = normalize(title).match(/^(.+?) \d{1,2}(?: |$)/u);
      if (numbered) prefixes.add(numbered[1]);
    }
    for (const answer of prefixes) {
      if (titles.has(answer)) acceptedPrefixes.push({ answer, film: describe(movie) });
    }
  }
  return {
    films: movies.length,
    playable: movies.filter(movie => movie.playable).length,
    acceptedKeys: exact.size,
    exactConflicts,
    nearbyTitles,
    acceptedPrefixes
  };
}
