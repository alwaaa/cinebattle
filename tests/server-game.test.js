import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Game, prepareCatalog } from '../server/game.js';
import { createSessions } from '../server/sessions.js';
import { createAppServer } from '../server/index.js';
import { validateResult } from '../server/results.js';
import { createRunHistory, EVENT_HISTORY_VERSION } from '../src/run-history.js';

const films = Array.from({ length: 10 }, (_, i) => ({
  kinopoiskId: i + 1, title: 'Кинокартина ' + i, year: 2000 + i,
  aliases: ['Picture ' + i], frames: ['https://example.test/' + i]
}));
const catalog = prepareCatalog(films);
const player = { mode: 'classic', nickname: 'Киноман', anonymous: false };
const random = () => 0.99999;

test('one frame at a time, bounded fallback and a deadline even with no browser clock', async t => {
  let ms = 0;
  const replacement = { ...films.at(-1), frames: ['first', 'second'] };
  const sessions = createSessions(async () => [...films.slice(0, -1), replacement], {}, { now: () => ms, random });
  t.after(() => sessions.close());
  const { token } = await sessions.start(player);
  const move = (version, action, fields) => sessions.act({ version, token, action, ...fields });
  const first = await move(0, 'reward', { item: 'golden_ticket' });
  assert.equal(first.frame, 'first');
  assert.equal(first.frames, undefined);
  ms += 2000;
  const second = await move(1, 'unavailable');
  assert.equal(second.frame, 'second');
  ms += 14495;
  const ready = await move(2, 'ready');
  assert.equal(ready.remainingMs, 5);
  ms += 10;
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal((await move(2, 'ready')).remainingMs, 0);
  const late = await move(3, 'answer', { text: replacement.title });
  assert.equal(late.feedback.outcome, 'timeout');
  assert.equal(late.state.health, 80);
  assert.deepEqual(await move(3, 'answer', { text: replacement.title }), late);
  await move(4, 'cancel');
  await assert.rejects(move(4, 'next'), /SESSION_EXPIRED/);
});

test('active questions withhold the solution, do not trust claimed points, outcomes or elapsed time', () => {
  let ms = 0;
  const game = new Game(player, catalog, { now: () => ms, random });
  assert.throws(() => game.act({ action: 'reward', item: 'oscar' }));
  game.act({ action: 'reward', item: 'golden_ticket' });
  assert.throws(() => game.act({ action: 'answer', text: 'Picture 9' }));
  assert.doesNotMatch(JSON.stringify(game.view()), /Кинокартина|Picture|aliases|kinopoiskId|seed/);
  ms += 900;
  game.act({ action: 'ready' });
  assert.throws(() => game.act({ action: 'ready' }));
  assert.throws(() => game.act({ action: 'answer', text: '' }));
  ms += 1000;
  assert.equal(game.act({ action: 'timeout' }).feedback, undefined);
  const a = game.act({ action: 'answer', text: 'Picture 9', elapsed: 0, score: 9e8 });
  assert.equal(a.feedback.outcome, 'correct');
  assert.equal(a.feedback.elapsed, 1000);
  assert.equal(game.state.score, 7500);
  assert.throws(() => game.act({ action: 'skip' }));
  game.act({ action: 'next' });
  ms += 50000;
  game.act({ action: 'ready' });
  assert.equal(game.view().remainingMs, 0);
  const b = game.act({ action: 'answer', text: 'Picture 8', elapsed: 1, outcome: 'correct' });
  assert.equal(b.feedback.outcome, 'timeout');
  assert.equal(game.state.health, 80);
});

test('franchise partial and typo matching use the complete server index', () => {
  const ring = { ...films[9], kinopoiskId: 328, title: 'Властелин колец: Братство кольца', aliases: ['Братство кольца'] };
  for (const [text, expected] of [['Властелин колец', 'partial'], ['Братсвто кольца', 'correct'], ['Фильм', 'mistake']]) {
    const game = new Game(player, prepareCatalog([...films.slice(0, 9), ring]), { random });
    game.act({ action: 'reward', item: 'golden_ticket' });
    game.act({ action: 'ready' });
    assert.equal(game.act({ action: 'answer', text }).feedback.outcome, expected);
  }
});

for (const [mode, seed, last] of [['classic', 7, 10], ['classic', 18, 10], ['endless', 9, 160]]) {
  test(mode + ' seed ' + seed + ': full game matches original rules and item history', () => {
    let ms = 0;
    const game = new Game({ ...player, mode }, catalog, { random, seed, now: () => ms });
    const history = createRunHistory(EVENT_HISTORY_VERSION, seed);
    const seen = new Set();
    let item, won = 0;
    for (let n = 0; n < 2000 && !game.result; n++) {
      const view = game.view();
      switch (view.phase) {
        case 'reward':
          item = view.offer.includes('vip_ticket') ? 'vip_ticket' : 'golden_ticket';
          assert.ok(view.offer.includes(item));
          game.act({ action: 'reward', item });
          break;
        case 'event': {
          const { choices, offers, event } = view.event;
          let index = -1, ids = [];
          if (event.id === 'recut' && offers.vip_ticket?.length) {
            assert.throws(() => game.act({ action: 'event', index: 1, ids: ['vip_ticket', 'vip_ticket'] }));
            index = 1;
            ids = ['vip_ticket', offers.vip_ticket[0]];
          } else if (event.id === 'slot') index = 2;
          else if (event.id === 'screening' && !choices[0].disabled) index = 0;
          else if (event.id === 'studio' && !choices[1].disabled) index = 1;
          const { eventResult } = game.act({ action: 'event', index, ids });
          history.recordEvent({ record: [event.id, index, ...ids], items: eventResult.items.map(id => ({ id })) });
          break;
        }
        case 'boss-intro': game.act({ action: 'boss' }); break;
        case 'frame': {
          const film = films.find(f => f.frames.includes(view.frame));
          if (seen.size === 10) seen.clear();
          assert.ok(!seen.has(film));
          seen.add(film);
          game.act({ action: 'ready' });
          ms += 2150;
          const { feedback } = game.act({ action: 'answer', text: view.fight && view.completed + 1 === last ? 'нет' : film.title });
          if (view.fight) {
            if (game.fight.battle.status !== 'ready') {
              history.recordBoss(game.fight);
              if (game.fight.reward) won++;
            }
          } else history.record(feedback.outcome, feedback.elapsed, item);
          item = undefined;
          break;
        }
        default: game.act({ action: 'next' });
      }
    }
    assert.equal(game.result.completedRounds, last);
    assert.deepEqual(validateResult({ ...game.result, ...history.result() }), game.result);
    assert.equal(won, mode === 'classic' ? 0 : 7);
  });
}

test('retries cannot duplicate a move or change a pending server result after a DB failure', async t => {
  let ms = 0, attempts = 0;
  const entries = [];
  const sessions = createSessions(async () => films, {
    async add(entry) { if (!attempts++) throw Error('offline'); entries.push(entry); },
    async list() { return entries; }
  }, { random, now: () => ms });
  t.after(() => sessions.close());
  let view = await sessions.start(player);
  const { token } = view;
  const first = { token, version: 0, action: 'reward', item: 'golden_ticket' };
  const [a, b] = await Promise.all([sessions.act(first), sessions.act(first)]);
  assert.deepEqual(a, b);
  await assert.rejects(sessions.act({ ...first, item: 'vip_ticket' }), /STALE_ACTION/);
  view = a;
  while (!view.receipt) {
    const action = { reward: 'reward', frame: 'ready', active: 'skip', feedback: 'next' }[view.phase];
    view = await sessions.act({ token, version: view.version, action, item: 'golden_ticket' });
  }
  assert.equal(view.receipt.saved, false);
  const retry = { id: view.receipt.id, score: 10000000 };
  const saved = await Promise.all([sessions.retry(retry), sessions.retry(retry)]);
  assert.equal(saved[0].saved, true);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].score, 0);
  assert.equal(entries[0].health, 0);
  ms += 31 * 60_000;
  await assert.rejects(sessions.act(first), /SESSION_EXPIRED/);
});

test('default HTTP API exposes no catalog answers and only stores a game finished on this server', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cinebattle-api-'));
  const server = createAppServer({ catalog: async () => films, dataFile: join(dir, 'results.json'), gameOptions: { random } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true }); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body) => fetch(base + '/api/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.deepEqual(await (await fetch(base + '/api/movies')).json(), { movies: 10, frames: 10 });
  assert.equal((await fetch(base + '/movies.js')).status, 404);
  assert.equal((await post('results', { ...player, score: 5000 })).status, 410);
  assert.equal((await post('game/start', { mode: 'x' })).status, 400);
  assert.equal((await post('game/act', { action: 'next' })).status, 410);
  let view = await (await post('game/start', player)).json();
  const { token } = view;
  let last;
  for (let i = 0; i < 40 && !view.receipt; i++) {
    const action = { reward: 'reward', frame: 'ready', active: 'skip', feedback: 'next' }[view.phase];
    last = { action, version: view.version, item: 'golden_ticket', token, score: 999999, health: 500 };
    view = await (await post('game/act', last)).json();
  }
  assert.deepEqual(view.receipt, { saved: true, place: 1 });
  assert.deepEqual(await (await post('game/act', last)).json(), view);
  const rows = await (await fetch(base + '/api/leaderboard')).json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].score, 0);
  assert.equal(rows[0].health, 0);
});
