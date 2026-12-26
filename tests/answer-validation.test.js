import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnswerIndex, normalize } from '../src/answer-validation.js';
import { catalogAnswerAliases } from '../server/catalog-answers.js';
import { auditAnswers } from '../server/answer-audit.js';

function film(kinopoiskId, title, year, rawAliases = []) {
  const official = [title, ...rawAliases];
  return { kinopoiskId, title, year, aliases: catalogAnswerAliases(kinopoiskId, official, official), playable: true };
}

function verify(index, movie, correct, wrong) {
  for (const answer of correct) assert.equal(index.matches(answer, movie), true, answer);
  for (const answer of wrong) assert.equal(index.matches(answer, movie), false, answer);
}

test('exact titles, punctuation, letters and bounded whole-title typos', () => {
  const knight = film(111543, 'Тёмный рыцарь', 2008, ['The Dark Knight', 'Dark Knight']);
  const interstellar = film(258687, 'Интерстеллар', 2014, ['Interstellar']);
  const shrek = film(430, 'Шрэк', 2001, ['Shrek']);
  const wallE = film(279102, 'ВАЛЛ·И', 2008, ['WALL·E']);
  const plus = film(535341, '1+1', 2011);
  const legend = film(601564, 'Легенда №17', 2012);
  const park = film(1200000, 'Парк', 2017);
  const films = [knight, interstellar, shrek, wallE, plus, legend, park];
  const answers = createAnswerIndex(films);
  verify(answers, knight, ['  «ТЕМНЫЙ — рыцарь!» ', 'The Dark Knight (2008)', 'Dark Knight'],
    ['Тёмный', 'Рыцарь', 'The Dark Knight 2009', 'The Dark Kni', '']);
  verify(answers, interstellar, ['Интерстелар', 'Intersetllar', 'Interstellar 2014'],
    ['Inter', 'Interstellar Part Two', 'Interstellar 2015', '!!!', null]);
  verify(answers, shrek, ['Шрек', 'Шрэк', 'Shrek', 'Шрек (2001)', 'Шрэк I'],
    ['Шрук', 'Шрек 2', 'Шрек II', 'Shrek Forever After']);
  verify(answers, wallE, ['ВАЛЛ-И', 'ВАЛЛИ', 'WALL-E', 'WALLE'], ['ВАЛЛ', 'Wall']);
  verify(answers, plus, ['1+1', '1 + 1', 'Один плюс один'], ['1-1', '1 1', '1+2']);
  verify(answers, legend, ['Легенда 17', 'Легенда № 17'], ['Легенда', 'Легенда 18', 'Легенда XVII']);
  verify(answers, park, ['Парк'], ['Парг', 'Пар', 'Парки']);
  assert.notEqual(normalize('1 − 1'), normalize('1+1'));
});

test('confirmed parts and subtitles work regardless of catalog order or missing installments', () => {
  const azkaban = film(322, 'Гарри Поттер и узник Азкабана', 2004,
    ['Harry Potter and the Prisoner of Azkaban']);
  const chamber = film(688, 'Гарри Поттер и Тайная комната', 2002);
  const terminator = film(444, 'Терминатор 2: Судный день', 1991, ['Terminator 2: Judgment Day']);
  const ring = film(328, 'Властелин колец: Братство кольца', 2001,
    ['Властелин колец', 'Братство кольца', 'Lord of the Rings', 'The Lord of the Rings']);
  const matrix = film(301, 'Матрица', 1999, ['The Matrix']);
  const reloaded = film(1200001, 'Матрица: Перезагрузка', 2003, ['The Matrix Reloaded']);
  const answers = createAnswerIndex([azkaban, terminator, chamber, ring, matrix, reloaded]);
  verify(answers, azkaban, ['Гарри Поттер 3', 'Гарри Поттер III', 'Гарри Поттер Ⅲ', 'Узник Азкабана',
    'Harry Potter 3', 'Harry Potter III', 'Harry Potter and the Prisoner of Azkaban'],
  ['Гарри Поттер', 'Гарри Поттер IV', 'Гарри Поттер 2', 'Harry Potter II', 'Гарри Поттер и Тайная комната']);
  verify(answers, terminator, ['Терминатор 2', 'Терминатор II: Судный день',
    'Terminator II: Judgment Day', 'Судный день'],
  ['Терминатор', 'Терминатор 3', 'Терминатор III: Судный день', 'Терминатор 3: Судный день', 'Судный']);
  verify(answers, ring, ['Братство кольца', 'Властелин колец 1', 'Lord of the Rings I'],
    ['Властелин колец', 'Властелин колец 2001', 'The Lord of the Rings', 'Lord of the Rings']);
  verify(answers, matrix, ['Матрица', 'The Matrix', 'Матрица I'], ['Матрица: Перезагрузка']);
  verify(answers, reloaded, ['Матрица: Перезагрузка'], ['Матрица', 'The Matrix']);
  assert.ok(createAnswerIndex([azkaban]).matches('Harry Potter 3', azkaban));
});

test('new imports use structured subtitles and explicit chapter numbers without a registry entry', () => {
  const original = film(1200010, 'Космическая станция', 2025, ['Space Station']);
  const sequel = film(1200011, 'Космическая станция: Глава 2: Тайна дальнего космоса', 2026,
    ['Space Station: Chapter II: Mystery of Deep Space', 'Space Station']);
  const unrelated = film(1200012, 'Тайна дальнего космоса', 1991);
  const prose = film(1200013, 'The Part I Played', 1992);
  const answers = createAnswerIndex([original, sequel]);
  verify(answers, sequel, ['Космическая станция II', 'Space Station 2', 'Тайна дальнего космоса',
    'Space Station: Chapter 2: Mystery of Deep Space', 'Mystery of Deep Space'],
  ['Космическая станция', 'Space Station', 'Space Station 1', 'Space Station III', 'Mystery of Deep']);
  assert.ok(answers.matches('Space Station', original));
  assert.ok(!createAnswerIndex([original, sequel, unrelated]).matches('Тайна дальнего космоса', sequel));
  verify(createAnswerIndex([prose]), prose, ['The Part I Played'], ['The Part 1 Played', 'The 1']);
});

test('shared main titles are accepted and ambiguous aliases can be resolved by year', () => {
  const original = film(1200002, 'The Escapists', 1981, ['Беглецы']);
  const remake = film(1200003, 'The Escapists', 2015, ['Беглецы']);
  const sameYear = film(1200004, 'Other Title', 2015, ['Беглецы']);
  const olderIndex = createAnswerIndex([original]);
  assert.ok(olderIndex.matches('Беглецы', original));
  const currentIndex = createAnswerIndex([original, remake, sameYear]);
  verify(currentIndex, original, ['Беглецы 1981', 'The Escapists (1981)', 'The Escapists'], ['Беглецы', 'The Escapists 2015']);
  verify(currentIndex, remake, ['The Escapists', 'The Escapists 2015'], ['Беглецы', 'Беглецы 2015', 'The Escapists 1981']);
  verify(currentIndex, sameYear, ['Other Title'], ['Беглецы 2015']);
});

test('Славные парни and Дюна are accepted for both releases without a year', () => {
  const goodfellas = film(350, 'Славные парни', 1990, ['Goodfellas']);
  const niceGuys = film(841152, 'Славные парни', 2016, ['The Nice Guys']);
  const dune = film(2882, 'Дюна', 1984, ['Dune']);
  const partOne = film(409424, 'Дюна', 2021, ['Dune: Part One']);
  const answers = createAnswerIndex([goodfellas, niceGuys, dune, partOne]);
  verify(answers, goodfellas, ['Славные парни', 'Славные парни 1990', 'Goodfellas'],
    ['Славные парни 2016', 'The Nice Guys', 'Дюна']);
  verify(answers, niceGuys, ['Славные парни', 'Славные парни 2016', 'The Nice Guys'],
    ['Славные парни 1990', 'Goodfellas']);
  verify(answers, dune, ['Дюна', 'Дюна 1984', 'Dune'], ['Дюна 2021', 'Dune: Part One']);
  verify(answers, partOne, ['Дюна', 'Дюна 2021', 'Dune: Part One'],
    ['Дюна 1984', 'Dune', 'Славные парни']);
});

test('exact names of other films take priority and ambiguous typos are rejected', () => {
  const first = film(1200005, 'Columbiana', 2000, ['The Garden']);
  const second = film(1200006, 'Colombiana', 2001, ['The Garden']);
  const near = film(1200007, 'Colymbiana', 2025);
  const answers = createAnswerIndex([first, second]);
  verify(answers, first, ['Columbiana'], ['Colombiana', 'Colymbiana', 'The Garden']);
  verify(answers, second, ['Colombiana'], ['Columbiana', 'Colymbiana', 'The Garden']);
  assert.ok(createAnswerIndex([first]).matches('Colymbiana', first));
  assert.ok(createAnswerIndex([first, second, near]).matches('Colymbiana', near));
  const report = auditAnswers([first, second]);
  assert.deepEqual(report.exactConflicts.map(({ answer }) => answer), ['the garden']);
  assert.equal(report.nearbyTitles.length, 2);
});

test('normalized spellings, typos and strict installments', () => {
  const cases = [
    ['Большой Стэн', ['Большой Стен', 'большой стён']],
    ['Побег из Шоушенка', ['Побег из Шоушэнка']],
    ['Человек-паук', ['Человек паук'], ['Человек']],
    ['Миссия: невыполнима', ['Миссия невыполнима']],
    ['В поисках Немо', ['В поисках Нема'], ['В поисках Дори', 'В поисках', 'поисках Немо']],
    ['Интерстеллар', ['Интерстелар']],
    ['Титаник', ['Титнаик', 'Титанник'], ['Тит', '', '   ', '?!']],
    ['Оппенгеймер', ['Опенгеймер']],
    ['Чужой', [], ['Чужие']],
    ['Такси 2', [], ['Такси 3', 'Такси']],
    ['Рокки 3', [], ['Рокки 4']],
    ['Rocky III', ['Rokcy Ⅲ'], ['Rocky II', 'Rocky IV']],
    ['Властелин колец: Братство кольца', [], ['Властелин колец: Две крепости']],
    ["Ocean’s Eleven", ["OCEAN'S ELEVEN", 'Oceans Elevne']]
  ];
  const movies = cases.map(([title]) => ({ title }));
  const index = createAnswerIndex(movies);
  cases.forEach(([, correct, wrong = []], i) => verify(index, movies[i], correct, wrong));
});

test('one shared budget by title length, excluding spaces and optional year', () => {
  for (const [length, limit] of [[4, 0], [5, 1], [9, 1], [10, 2], [19, 2], [20, 3]]) {
    const title = 'abcdefghijklmnopqrst'.slice(0, length);
    const movie = { title, year: 2005 };
    const index = createAnswerIndex([movie]);
    const typo = count => 'z'.repeat(count) + title.slice(count);
    verify(index, movie, [typo(limit)], [typo(limit + 1), typo(limit + 1) + ' 2005']);
  }
  const movie = { title: 'Black Swan' };
  verify(createAnswerIndex([movie]), movie, ['Blak Swan'], ['Blak Swon']);
});
