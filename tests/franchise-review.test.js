import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewFranchises } from '../server/franchise-review.js';

const film = (kinopoiskId, title, ...aliases) => ({ kinopoiskId, title, aliases });

test('one new installment can extend a known franchise without repeating assigned IDs', () => {
  const groups = reviewFranchises([film(301, 'Матрица'), film(9999999, 'Другая часть', 'The Matrix IV'),
    film(9999998, 'Матричный код')]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].existing, true);
  assert.deepEqual([...groups[0].films.keys()], [9999999]);
});

test('numbers, subtitles and bilingual aliases produce one review group', () => {
  const movies = [film(1, 'Такси', 'Taxi'), film(2, 'Такси 2', 'Taxi II'),
    film(3, 'Такси: Возвращение', 'Taxi: Return')];
  const groups = reviewFranchises(movies, []);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'Такси');
  assert.equal(groups[0].films.size, 3);
});

test('a single movie with several aliases does not form a new group', () => {
  assert.deepEqual(reviewFranchises([film(1, 'Брат', 'Брат I', 'Брат 1')], []), []);
});

test('identical titles alone do not provide evidence of a sequel', () => {
  const [group] = reviewFranchises([film(1, 'Дюна', 'Дюна: Часть первая'), film(2, 'Дюна')], []);
  assert.equal(group.reasons.size, 0);
});
