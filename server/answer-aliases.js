// Keyed by Kinopoisk ID. Keep verified spellings, subtitles and part numbers here
// so that re-imports do not overwrite them. Exclusions also cover existing rows.
export const answerAliases = {
  299: { add: ['Перезагрузка'], part: [2, 'Матрица', 'The Matrix', 'Matrix'] },
  316: { part: [3, 'Матрица', 'The Matrix', 'Matrix'] },
  5928: { part: [2, 'Один дома', 'Home Alone'] },
  5619: {
    add: ['Месть ситхов', 'Revenge of the Sith', 'Звёздные войны Эпизод III', 'Star Wars Episode III'],
    part: [3, 'Звёздные войны', 'Star Wars']
  },
  301: { part: [1, 'Матрица', 'The Matrix', 'Matrix'] },
  322: {
    add: ['Узник Азкабана', 'Prisoner of Azkaban', 'The Prisoner of Azkaban'],
    part: [3, 'Гарри Поттер', 'Harry Potter']
  },
  328: {
    exclude: ['Властелин колец', 'The Lord of the Rings', 'Lord of the Rings'],
    part: [1, 'Властелин колец', 'The Lord of the Rings', 'Lord of the Rings']
  },
  389: { add: ['Leon'] },
  430: { add: ['Шрек'], part: [1, 'Шрэк', 'Шрек', 'Shrek'] },
  444: {
    add: ['Судный день', 'Judgment Day', 'Terminator 2: Judgement Day'],
    part: [2, 'Терминатор', 'Terminator']
  },
  476: { part: [1, 'Назад в будущее', 'Back to the Future'] },
  688: {
    add: ['Тайная комната', 'Chamber of Secrets', 'The Chamber of Secrets'],
    part: [2, 'Гарри Поттер', 'Harry Potter']
  },
  689: {
    add: ['Философский камень', "Philosopher's Stone", "Sorcerer's Stone",
      "Harry Potter and the Philosopher's Stone", "The Philosopher's Stone", "The Sorcerer's Stone"],
    part: [1, 'Гарри Поттер', 'Harry Potter']
  },
  4374: {
    add: ['Проклятие Чёрной жемчужины', 'The Curse of the Black Pearl', 'Curse of the Black Pearl'],
    part: [1, 'Пираты Карибского моря', 'Pirates of the Caribbean']
  },
  63991: {
    add: ['Сундук мертвеца', "Dead Man's Chest"],
    part: [2, 'Пираты Карибского моря', 'Pirates of the Caribbean']
  },
  263531: { add: ['Avengers'], part: [1, 'Мстители', 'Avengers', 'The Avengers'] },
  279102: { add: ['ВАЛЛИ', 'WALLE'] },
  409424: { add: ['Dune Part 1', 'Дюна: Часть 1'], part: [1, 'Дюна', 'Dune'] },
  462360: { add: ['Дедпул'], part: [1, 'Дэдпул', 'Дедпул', 'Deadpool'] },
  535341: { add: ['Один плюс один'] },
  843649: {
    add: ['Война бесконечности', 'Infinity War'],
    part: [3, 'Мстители', 'Avengers']
  },
  843650: {
    add: ['Финал', 'Endgame'],
    part: [4, 'Мстители', 'Avengers']
  },
  930878: { add: ['Т34', 'T-34', 'T34'] },
  1267348: { part: [4, 'Джон Уик', 'John Wick'] },
  41519: { part: [1, 'Брат'] },
  41520: { part: [2, 'Брат'] },
  1109271: { add: ['Чумной доктор'] },
  4419497: { add: ['Конь на троне'] },
  4489198: { add: ['Пуп Земли'] },
  597: { exclude: ['Затерянный мир'] },
  1060: { exclude: ['Затерянный мир', 'Jurassic Park'] },
  8244: { exclude: ['The Movie'] },
  8932: { exclude: ['The Movie'] },
  397541: { exclude: ['Высокое напряжение'] },
  602409: { exclude: ['Высокое напряжение'] },
  1047492: { add: ['From the World of John Wick: Ballerina'] }
};
