import { normalize } from '../src/answer-validation.js';
import { franchises } from '../src/franchises.js';

// Keep punctuation until after splitting subtitles. Never use these guesses in gameplay.
function titleParts(title) {
  const stem = title.split(/[:：]|(?<!\.)[.!]\s+|\s+[-–—]\s+/u)[0]
    .replace(/\s+(?:(?:часть|глава|эпизод|part|chapter|vol\.?)\s+)?(?:\d{1,2}|x|ix|iv|v?i{1,3}|v)(?:\s.*)?$/iu, '');
  return { key: normalize(stem), stem, marked: stem !== title };
}

export function reviewFranchises(movies, registry = franchises) {
  const assigned = new Set(registry.flatMap(f => f.movieIds));
  const known = new Map();
  for (const f of registry) {
    for (const name of [f.name, ...f.ru, ...f.en]) known.set(normalize(name), f);
  }
  const groups = new Map();
  function add(key, name, movie, reason, existing = false) {
    if (!groups.has(key)) groups.set(key, { name, existing, reasons: new Set(), films: new Map() });
    const group = groups.get(key);
    group.films.set(movie.kinopoiskId, movie);
    if (reason) group.reasons.add(reason);
  }
  for (const movie of movies) {
    if (!Number.isSafeInteger(movie.kinopoiskId) || !movie.title) throw new Error('Invalid catalog entry');
    if (assigned.has(movie.kinopoiskId)) continue;
    for (const title of new Set([movie.title, ...(movie.aliases ?? [])])) {
      const { key, stem, marked } = titleParts(title);
      const words = normalize(title).split(' ');
      for (let i = 1; i <= words.length; i++) {
        const prefix = words.slice(0, i).join(' ');
        const f = known.get(prefix);
        if (f) add('known:' + f.id, f.name, movie, 'Название из справочника', true);
        if (f) break;
        if (prefix === key && key.length >= 3) {
          add(key, stem, movie, marked ? 'Номер или подзаголовок' : null);
        } else if (i >= 2 && prefix.length >= 7 && !/^(the|a|an|в|на|не|и) /.test(prefix)) {
          add(prefix, prefix[0].toUpperCase() + prefix.slice(1), movie, 'Общее начало названий');
        }
      }
    }
  }
  const unique = new Map();
  for (const group of groups.values()) {
    if (!group.existing && group.films.size < 2) continue;
    const signature = group.existing ? 'known:' + group.name : [...group.films.keys()].sort().join(',');
    const previous = unique.get(signature);
    const rank = g => Number(g.reasons.has('Номер или подзаголовок')) * 2 + Number(/[а-яё]/i.test(g.name));
    if (!previous || rank(group) > rank(previous)) unique.set(signature, group);
  }
  for (const group of unique.values()) {
    const titles = new Set([...group.films.values()].map(m => normalize(m.title)));
    if (!group.existing && titles.size === 1) group.reasons.clear();
  }
  return [...unique.values()].sort((a, b) => b.existing - a.existing || a.name.localeCompare(b.name, 'ru'));
}
