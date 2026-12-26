import test from 'node:test';
import assert from 'node:assert/strict';
import { isRewardRound, isRunFinished, maxRunScore, resolveRound, skipRound } from '../rules.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { createEndlessRoundSource } from '../src/movie-catalog.js';

const film = id => ({ kinopoiskId: id, title: 'Film ' + id, frames: ['frame-' + id] });

test('endless continues beyond 10 rounds and counts the round that takes the last HP', () => {
  assert.equal(maxRunScore(ENDLESS_MODE), Infinity);
  let state = { health: 100, score: 0, correct: 0 };
  let completedRounds = 0;
  const rewards = [];
  while (!isRunFinished(state.health, completedRounds, ENDLESS_MODE)) {
    if (isRewardRound(completedRounds, ENDLESS_MODE.rounds, ENDLESS_MODE.rewardEvery)) rewards.push(completedRounds);
    state = completedRounds < 11 ? resolveRound(state, true, 0) : skipRound(state);
    completedRounds++;
    if (completedRounds === 10) {
      assert.equal(isRunFinished(state.health, completedRounds, CLASSIC_MODE), true);
      assert.equal(isRunFinished(state.health, completedRounds, ENDLESS_MODE), false);
    }
    assert.ok(completedRounds <= 16);
  }
  assert.equal(state.health, 0);
  assert.equal(state.correct, 11);
  assert.equal(completedRounds, 16);
  assert.deepEqual(rewards, [0, 2, 4, 6, 8, 10, 12, 14]);
});

test('endless shuffles each pass, deduplicates films and buffers only two frames', async t => {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const movies = Array.from({ length: 5 }, (_, i) => film(i + 1));
  const randomValues = [...Array(4).fill(.99), ...Array(4).fill(0)];
  t.mock.method(Math, 'random', () => randomValues.shift() ?? .99);
  const load = t.mock.fn(async url => ({ url }));
  const duplicate = { ...movies[0], aliases: ['Another title'] };
  const source = createEndlessRoundSource([...movies, duplicate], controller.signal, load);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(load.mock.callCount(), 2);
  const ids = [];
  for (let i = 0; i < 10; i++) {
    const round = await source.nextRound();
    assert.equal(round.acceptsAnswer(round.title), true);
    assert.equal(round.acceptsAnswer('Another title'), round.kinopoiskId === 1);
    ids.push(round.kinopoiskId);
  }
  assert.deepEqual(ids.slice(0, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids.slice(5), [2, 3, 4, 5, 1]);
});

test('endless falls back to another still and resumes after a frame error', async t => {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const movie = { ...film(1), frames: ['first', 'second'] };
  t.mock.method(Math, 'random', () => .99);
  let available = false;
  const load = t.mock.fn(async url => {
    if (!available || url === 'first') throw new Error('unavailable');
    return { url };
  });
  const source = createEndlessRoundSource([movie], controller.signal, load);
  await assert.rejects(source.nextRound(), /No reachable frames/);
  assert.deepEqual(load.mock.calls.map(call => call.arguments[0]), ['first', 'second']);
  available = true;
  assert.equal((await source.nextRound()).image.url, 'second');
});

test('aborting an endless source rejects an in-flight round and stops filling the buffer', async () => {
  const controller = new AbortController();
  let finishLoad;
  const load = () => new Promise(resolve => { finishLoad = resolve; });
  const source = createEndlessRoundSource([film(1), film(2)], controller.signal, load);
  const round = source.nextRound();
  controller.abort();
  finishLoad({});
  await assert.rejects(round, { name: 'AbortError' });
  assert.throws(() => source.nextRound(), { name: 'AbortError' });
});
