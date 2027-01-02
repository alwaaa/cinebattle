import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer } from '../server/index.js';
import { validateResult } from '../server/results.js';
import { createRun, maxRunScore, resolveRound } from '../rules.js';
import { acquireItem } from '../src/inventory.js';
import { ITEMS } from '../src/items.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { createRunHistory, MAX_RECORDED_ROUNDS, MAX_RESULT_ITEMS, RESULT_BODY_LIMIT } from '../src/run-history.js';

function play(mode, roundHistory) {
  let state = createRun();
  for (const [i, [outcome, elapsed, id]] of roundHistory.entries()) {
    const context = { mode, roundNumber: i + 1 };
    if (id) state = acquireItem(state, ITEMS.find(item => item.id === id), context);
    state = resolveRound(state, outcome === 'correct', elapsed, undefined, { ...context, outcome });
    assert.equal(state.inventory.previousRound.outcome, outcome);
  }
  return {
    id: 'a'.repeat(32), anonymous: true, mode: mode.id, roundHistory,
    completedRounds: roundHistory.length, score: state.score, health: state.health
  };
}

const classicHistory = [
  ['correct', 18999, 'perfect_script'], ['timeout', 19000],
  ['correct', 500, 'big_popcorn'], ['correct', 16000],
  ['correct', 500, 'blood_contract'], ['correct', 500],
  ['correct', 500, 'film_camera'], ['correct', 500],
  ['correct', 500, 'word_of_mouth'], ['correct', 500]
];

test('classic validation replays health-dependent duration, contract damage, popcorn, camera and the radio', () => {
  const result = play(CLASSIC_MODE, classicHistory);
  assert.equal(result.health, 58);
  assert.equal(result.score, 87752);
  assert.ok(result.score <= maxRunScore());
  const stored = validateResult(result);
  assert.equal(stored.score, result.score);
  assert.equal(stored.health, result.health);
  assert.equal(Object.hasOwn(stored, 'roundHistory'), false);

  const withRound = (index, round) => ({ ...result, roundHistory: classicHistory.with(index, round) });
  assert.throws(() => validateResult({ ...result, score: result.score + 1 }), /история/);
  assert.throws(() => validateResult({ ...result, health: result.health + 1 }), /история/);
  assert.throws(() => validateResult(withRound(1, ['skip', 19000])), /история/);
  assert.throws(() => validateResult(withRound(1, ['timeout', 18999])), /история/);
  assert.throws(() => validateResult(withRound(1, ['timeout', 19000, 'vip_ticket'])), /история/);
  assert.throws(() => validateResult(withRound(2, ['correct', 500])), /история/);
  assert.throws(() => validateResult(withRound(0, ['correct', 500, 'popcorn'])), /история/);
  assert.throws(() => validateResult(withRound(6, ['correct', 500, 'blood_contract'])), /история/);
  assert.throws(() => validateResult({ ...result, roundHistory: classicHistory.slice(0, -1) }), /история/);
});

test('endless validation replays protection, low-health timer and death on a correct answer after round ten', () => {
  const history = [
    ['correct', 500, 'blood_contract'], ['correct', 500],
    ['correct', 500, 'energy_drink'], ['correct', 500],
    ['correct', 500, 'film_camera'], ['mistake', 500],
    ['skip', 500, 'editing_scissors'], ['correct', 500],
    ['correct', 500, 'word_of_mouth'], ['correct', 500],
    ['mistake', 500, 'last_screening'], ['correct', 500],
    ['timeout', 20000, 'stand_in'], ['correct', 500],
    ['correct', 3000, 'season_pass']
  ];
  const result = play(ENDLESS_MODE, history);
  assert.equal(result.health, 0);
  assert.equal(validateResult(result).completedRounds, 15);
  assert.throws(() => validateResult({
    ...result, roundHistory: history.with(12, ['timeout', 19999, 'stand_in'])
  }), /история/);
  assert.throws(() => validateResult({
    ...result, completedRounds: 16, roundHistory: [...history, ['mistake', 500]]
  }), /история/);
  assert.throws(() => validateResult({
    ...result, completedRounds: 14, roundHistory: history.slice(0, 14)
  }), /история/);
});

test('classic accepts a reachable high-scoring contract and camera combination', () => {
  const picks = ['blood_contract', 'film_camera', 'devils_deal', 'race_against_time', 'premiere'];
  const result = play(CLASSIC_MODE, picks.flatMap(id => [['correct', 0, id], ['correct', 0]]));
  assert.equal(result.score, 341501);
  assert.equal(result.health, 0);
  assert.equal(validateResult(result).score, 341501);
});

test('classic replay rejects a third big popcorn acquisition even if it supplies no extra healing', () => {
  const picks = ['big_popcorn', 'big_popcorn', 'golden_ticket', 'vip_ticket', 'premiere'];
  const history = picks.flatMap(id => [['correct', 500, id], ['correct', 500]]);
  const valid = play(CLASSIC_MODE, history);
  assert.equal(validateResult(valid).score, valid.score);
  const invalid = play(CLASSIC_MODE, history.with(4, ['correct', 500, 'big_popcorn']));
  assert.throws(() => validateResult(invalid), /история/);
});

test('a finished run keeps the starter, spent charges and repeated instant rewards in pickup order', () => {
  const rounds = [
    ['mistake', 500, 'second_take'], ['mistake', 500],
    ['correct', 500, 'popcorn'], ['mistake', 500],
    ['correct', 500, 'popcorn'], ['correct', 500],
    ['correct', 500, 'golden_ticket'], ['correct', 500],
    ['correct', 500, 'golden_ticket'], ['correct', 500]
  ];
  const history = createRunHistory();
  for (const round of rounds) history.record(...round);
  const result = play(CLASSIC_MODE, rounds);
  const items = ['second_take', 'popcorn', 'popcorn', 'golden_ticket', 'golden_ticket'];
  assert.deepEqual(history.result(), { roundHistory: rounds, items });
  assert.deepEqual(validateResult({ ...result, ...history.result() }).items, items);
  assert.deepEqual(createRunHistory().result().items, []);
});

test('classic replay accepts full-HP healing rewards and retains repeated rewind and medkit pickups', () => {
  const rounds = [
    ['correct', 500, 'combo_pack'], ['mistake', 500],
    ['correct', 500, 'rewind'], ['mistake', 500],
    ['correct', 500, 'stunt_medkit'], ['mistake', 500],
    ['correct', 500, 'rewind'], ['mistake', 500],
    ['correct', 500, 'stunt_medkit'], ['correct', 500]
  ];
  const history = createRunHistory();
  for (const round of rounds) history.record(...round);
  const result = play(CLASSIC_MODE, rounds);
  assert.equal(result.health, 73);
  const stored = validateResult({ ...result, ...history.result() });
  assert.deepEqual(stored.items, ['combo_pack', 'rewind', 'stunt_medkit', 'rewind', 'stunt_medkit']);
});

test('endless item history survives the replay limit and keeps the score submittable beyond its own limit', () => {
  const history = createRunHistory();
  for (let round = 0; round < MAX_RESULT_ITEMS * ENDLESS_MODE.rewardEvery; round++) {
    history.record('correct', 0, round % ENDLESS_MODE.rewardEvery === 0 ? 'golden_ticket' : undefined);
  }
  const expected = Array(MAX_RESULT_ITEMS).fill('golden_ticket');
  assert.deepEqual(history.result(), { items: expected });
  const completedRounds = MAX_RESULT_ITEMS * ENDLESS_MODE.rewardEvery;
  const result = { id: 'b'.repeat(32), anonymous: true, mode: 'endless', completedRounds, health: 0, score: 0 };
  assert.deepEqual(validateResult({ ...result, ...history.result() }).items, expected);
  for (const items of [[...expected, 'oscar'], 'oscar', [null], ['golden_ticket\n'], ['a'.repeat(49)]]) {
    assert.throws(() => validateResult({ ...result, items }), /история предметов/);
  }
  history.record('mistake', 0, 'oscar');
  assert.deepEqual(history.result(), {});
});

test('the replay budget keeps request size bounded while legacy result payloads are accepted', () => {
  const mode = ENDLESS_MODE.id;
  const result = { id: 'b'.repeat(32), anonymous: true, mode, completedRounds: MAX_RECORDED_ROUNDS + 1, health: 0, score: 0 };
  assert.equal(validateResult(result).mode, mode);
  const round = ['correct', 0.00012345678901234567, 'race_against_time'];
  assert.ok(Buffer.byteLength(JSON.stringify({ ...result, roundHistory: Array(MAX_RECORDED_ROUNDS).fill(round) })) < RESULT_BODY_LIMIT);
  assert.throws(() => validateResult({
    ...result, roundHistory: Array(result.completedRounds).fill(round)
  }), /история/);
});

test('the results endpoint accepts and validates an endless replay larger than a legacy payload', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cinebattle-replay-'));
  const server = createAppServer({ legacyApi: true, dataFile: join(dir, 'results.json') });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const rounds = Array.from({ length: 240 }, (_, index) => index % 2 === 0
    ? ['correct', 500, 'perfect_script']
    : ['correct', 500]);
  const failures = [
    ['mistake', 500, 'perfect_script'], ['mistake', 500],
    ['mistake', 500, 'perfect_script'], ['mistake', 500],
    ['mistake', 500, 'perfect_script']
  ];
  const result = play(ENDLESS_MODE, [...rounds, ...failures]);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) > 4096);
  const submit = input => fetch(base + '/api/results', { method: 'POST', body: JSON.stringify(input) });
  assert.equal((await submit({ ...result, score: result.score + 1 })).status, 400);
  assert.equal((await submit(result)).status, 201);
  const items = Array(MAX_RESULT_ITEMS).fill('perfect_script');
  const completedRounds = MAX_RESULT_ITEMS * ENDLESS_MODE.rewardEvery;
  const longRun = { ...result, id: 'c'.repeat(32), roundHistory: undefined, completedRounds, items, score: 1 };
  assert.ok(Buffer.byteLength(JSON.stringify(longRun)) > 4096);
  assert.equal((await submit(longRun)).status, 201);
  const board = await fetch(base + '/api/leaderboard?mode=endless');
  const [entry, itemsOnly] = await board.json();
  assert.equal(entry.score, result.score);
  assert.equal(entry.completedRounds, result.completedRounds);
  assert.equal(Object.hasOwn(entry, 'items'), false);
  assert.deepEqual(itemsOnly.items, items);
});
