import { normalize } from '../src/answer-validation.js';
import { answerAliases } from './answer-aliases.js';

const romanDigits = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'],
  [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
];
const partLabels = new Set(['часть', 'глава', 'эпизод', 'part', 'chapter', 'episode'].map(normalize));
const labelledPart = /^(.+?)(?:\s*:\s*|\s+)(?:часть|глава|эпизод|part|chapter|episode)\s+(\d+|[ivxlcdm]+)(?=\s*(?:$|[:–—-]))/iu;

function romanNumber(value) {
  let roman = '';
  for (const [number, letters] of romanDigits) {
    roman += letters.repeat(Math.floor(value / number));
    value %= number;
  }
  return roman;
}

function explicitPart(title) {
  const match = title.normalize('NFKC').trim().match(labelledPart);
  if (!match) return null;
  const root = normalize(match[1]);
  const token = match[2].toLowerCase();
  if (!root) return null;
  const arabic = /^[1-9]\d{0,3}$/.test(token) ? Number(token) : null;
  if (arabic && arabic <= 3999) return [arabic, root];

  let rest = token.toUpperCase(), value = 0;
  for (const [number, letters] of romanDigits) {
    while (rest.startsWith(letters)) {
      value += number;
      rest = rest.slice(letters.length);
    }
  }
  return value > 0 && value <= 3999 && !rest && romanNumber(value).toLowerCase() === token
    ? [value, root] : null;
}

function subtitle(title) {
  const separator = title.lastIndexOf(':');
  if (separator <= 0 || !/\p{L}/u.test(title.slice(0, separator))) return null;
  const suffix = title.slice(separator + 1).trim();
  const [first, ...rest] = normalize(suffix).split(' ');
  // Generic labels and single-word subtitles require a reviewed alias.
  return rest.length && !partLabels.has(first) && (suffix.match(/\p{L}/gu)?.length ?? 0) >= 8
    ? suffix : null;
}

export function catalogAnswerAliases(kinopoiskId, aliases, officialTitles = []) {
  const { add = [], exclude = [], part } = answerAliases[kinopoiskId] ?? {};
  const excluded = new Set(exclude.map(normalize));
  const all = [...aliases, ...add, ...officialTitles.map(subtitle).filter(Boolean)];
  const parts = officialTitles.map(explicitPart).filter(Boolean);
  if (part) parts.push(part);
  for (const [number, ...names] of parts) {
    const roman = romanNumber(number);
    const forms = [String(number), roman.toLowerCase()];
    const roots = new Set(names.map(normalize));
    if (number > 1) for (const root of roots) excluded.add(root);
    for (const alias of [...aliases, ...add, ...officialTitles]) {
      const words = normalize(alias).split(' ');
      const position = words.findIndex((word, i) => forms.includes(word) &&
        (roots.has(words.slice(0, i).join(' ')) ||
         (partLabels.has(words[i - 1]) && roots.has(words.slice(0, i - 1).join(' ')))));
      if (position === -1) continue;
      const alternate = words[position] === forms[0] ? forms[1] : forms[0];
      all.push([...words.slice(0, position), alternate, ...words.slice(position + 1)].join(' '));
    }
    for (const name of names) all.push(name + ' ' + number, name + ' ' + roman);
  }
  return [...new Set(all.filter(alias => !excluded.has(normalize(alias))))];
}
