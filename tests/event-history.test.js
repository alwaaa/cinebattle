import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer } from '../server/index.js';
import { validateResult } from '../server/results.js';
import { createRun, resolveRound } from '../rules.js';
import { createEventManager } from '../src/event-manager.js';
import { createRunHistory, EVENT_HISTORY_VERSION, MAX_RECORDED_ROUNDS, RESULT_BODY_LIMIT } from '../src/run-history.js';
import { planRound } from '../src/boss-config.js';
import { createBossBattle } from '../src/boss-battle.js';
import { acquireItem } from '../src/inventory.js';
import { ITEMS } from '../src/items.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';

function play(seed, mode, lastRound, choose, itemId = 'vip_ticket') {
  const events = createEventManager(seed);
  const history = createRunHistory(EVENT_HISTORY_VERSION, seed);
  let state = createRun();
  const item = ITEMS.find(candidate => candidate.id === itemId);
  for (let roundNumber = 1; roundNumber <= lastRound; roundNumber++) {
    const context = { mode, roundNumber };
    const { boss, reward } = planRound(state, mode, roundNumber);
    if (reward) state = acquireItem(state, item, context);
    const pending = events.open(state, context);
    if (pending) {
      const result = choose(pending, roundNumber - 1);
      history.recordEvent(result);
      state = result.state;
    }
    if (boss) {
      const fight = createBossBattle(boss, roundNumber, state);
      while (fight.beginQuestion()) fight.answer(roundNumber === lastRound ? 'mistake' : 'correct', 300);
      history.recordBoss(fight);
      if (fight.reward) state = fight.reward.state;
      else state = { ...state, health: 0 };
    } else {
      history.record('correct', 500, reward ? itemId : undefined);
      state = resolveRound(state, true, 500, undefined, context);
    }
  }
  return { ...history.result(), anonymous: true, id: 'b'.repeat(32), mode: mode.id, completedRounds: lastRound,
    score: state.score, health: state.health };
}

test('v3 requires exact classic replay, including above-legacy HP and the seeded slot outcome', () => {
  const result = play(20, CLASSIC_MODE, 10, pending => pending.choose(1));
  assert.equal(validateResult(result).health, 160);
  const slot = play(18, CLASSIC_MODE, 10, pending => pending.choose(2));
  assert.equal(validateResult(slot).score, 85000);
  for (const change of [{ historyVersion: undefined }, { historyVersion: 4 }, { roundHistory: undefined },
    { eventSeed: -1 }, { eventSeed: 114 }, { eventSeed: 2 ** 32 }, { eventHistory: [] },
    { eventHistory: [['slot', 1]] }, { eventHistory: [['slot', 2, 'extra']] },
    { eventHistory: [['slot', 2], ['slot', 2]] }, { eventHistory: [['deal', 2]] },
    { items: [] }, { health: 151 }, { score: 85001 }]) {
    assert.throws(() => validateResult({ ...slot, ...change }));
  }
});

test('server validates paid choices and replacement offers, preserving spent and received items in order', () => {
  const valid = play(7, CLASSIC_MODE, 10, pending => pending.choose(1, 'vip_ticket', pending.offer('vip_ticket')[0].id));
  const [[id, index, removed, added]] = valid.eventHistory;
  assert.deepEqual(validateResult(valid).items, [...Array(4).fill('vip_ticket'), added, 'vip_ticket']);
  assert.throws(() => validateResult({ ...valid, eventHistory: [[id, index, removed, removed]] }));
  assert.throws(() => validateResult({ ...valid, eventHistory: [[id, index, 'unknown', added]] }));
  const deal = play(38, CLASSIC_MODE, 10, pending => pending.choose(2), 'devils_deal');
  assert.equal(validateResult(deal).health, 4);
  assert.throws(() => validateResult({ ...deal, eventHistory: [['deal', 0]] }));
});

test('replay orders rewards before events, counts a boss once and only opens after victory on round 140', () => {
  for (const last of [140, 160]) {
    const result = play(9, ENDLESS_MODE, last, (pending, completed) => {
      if (completed === 14) assert.equal(pending.state.inventory.counts.vip_ticket, 8);
      if (completed === 140) assert.equal(pending.state.lastBossRound, 140);
      if (pending.event.id === 'screening') return pending.choose(0);
      if (pending.event.id === 'recut') return pending.choose(1, 'vip_ticket', pending.offer('vip_ticket')[0].id);
      if (pending.event.id === 'studio') return pending.choose(1);
      return pending.choose(0);
    });
    assert.equal(result.roundHistory[19][2].length, 4);
    assert.equal(result.roundHistory.length, last);
    assert.equal(result.eventHistory.length, last === 140 ? 19 : 22);
    assert.deepEqual(validateResult({ ...result, items: undefined }).items, result.items);
    assert.throws(() => validateResult({ ...result, eventHistory: result.eventHistory.slice(1) }));
    assert.throws(() => validateResult({ ...result, items: result.items.slice(1) }));
  }
});

test('death at the seventh round needs no event and rejects an extra event', () => {
  const result = play(0, CLASSIC_MODE, 7, () => assert.fail(), 'directors_cut');
  result.roundHistory = result.roundHistory.map((row, i) => i < 2 ? row : row.with(0, 'mistake'));
  result.health = 0;
  result.score = 10000;
  assert.equal(validateResult(result).health, 0);
  assert.throws(() => validateResult({ ...result, eventHistory: [['film', -1]] }));
});

test('event replays fit the request budget and keep acquisitions beyond the round limit', () => {
  const history = createRunHistory(EVENT_HISTORY_VERSION, 1);
  const elapsed = 0.00012345678901234567;
  for (let i = 1; i <= MAX_RECORDED_ROUNDS; i++) {
    if (i > 1 && (i - 1) % 7 === 0) history.recordEvent({ record: ['rehearsal', -1], items: [] });
    if (i % 20) history.record('correct', elapsed, i % 2 ? 'race_against_time' : undefined);
    else history.recordBoss({ battle: { bossId: 'davel' }, questions: Array(9).fill(['mistake', 9999]) });
  }
  const { items, ...body } = history.result();
  assert.ok(Buffer.byteLength(JSON.stringify(body)) < RESULT_BODY_LIMIT - 1024);
  history.record('correct', 1, 'oscar');
  assert.deepEqual(history.result(), { items: [...items, 'oscar'] });
});

test('API saves a replay-derived gift list in the leaderboard and rejects tampered results', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cinebattle-events-'));
  const server = createAppServer({ legacyApi: true, dataFile: join(dir, 'results.json') });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const { items, ...result } = play(4, CLASSIC_MODE, 10, pending => pending.choose(0));
  const send = body => fetch(base + '/api/results?includePlace=1', { method: 'POST', body: JSON.stringify(body) });
  assert.equal((await send({ ...result, score: result.score + 1 })).status, 400);
  assert.deepEqual(await (await send(result)).json(), { saved: true, place: 1 });
  const [entry] = await (await fetch(base + '/api/leaderboard?mode=classic')).json();
  assert.equal(entry.score, result.score);
  assert.equal(entry.health, result.health);
  assert.equal(items.length, 7);
  assert.deepEqual(entry.items, items);
});
