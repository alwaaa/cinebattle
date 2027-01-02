import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessions } from '../server/sessions.js';
import { fetchStill } from '../server/frame-service.js';
import { revealFrame } from '../src/session-api.js';

const movies = Array.from({ length: 32 }, (_, i) => ({
  kinopoiskId: i + 1, title: 'Кинокартина ' + i, year: 1990 + i, frames: ['a' + i, 'b' + i]
}));

async function fixture(t, { mode = 'classic', store = {}, loadImage = async url => Buffer.from(url) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cinebattle-qa-'));
  let time = 0, sessions, view, last;
  const catalog = movies.slice();
  function restart() {
    sessions?.close();
    sessions = createSessions(async () => catalog, store, {
      journalPath: join(dir, 'journal.db'), loadImage, now: () => time, seed: 7, random: () => 0.99999
    });
  }
  restart();
  t.after(() => { sessions.close(); rmSync(dir, { recursive: true, force: true }); });
  const { token, ...initial } = await sessions.start({ mode, anonymous: true });
  view = initial;
  const current = () => ({ token, version: view.version });
  return {
    restart, catalog, get view() { return view; }, tick(ms) { time += ms; },
    packet: () => sessions.frame(current()),
    retry: id => sessions.retry({ id }),
    repeat: () => sessions.act(last),
    async move(action, fields) {
      const input = { ...current(), action, ...fields };
      view = await sessions.act(input);
      last = input;
      return view;
    }
  };
}

test('only server-confirmed missing images permit a replacement, and the same film stays locked', async t => {
  const seen = [];
  let offline = true;
  const s = await fixture(t, { loadImage: async url => {
    seen.push(url);
    if (offline) throw Error('offline');
    return url === 'b30' ? Buffer.from('ok') : null;
  } });
  await s.move('reward', { item: 'directors_cut' });
  assert.equal(s.view.sealed, true);
  assert.equal(s.view.frame, undefined);
  await assert.rejects(s.move('unavailable'), /WRONG_PHASE/);
  await assert.rejects(s.move('ready'), /INVALID_ACTION/);
  await assert.rejects(s.packet(), /FRAME_RETRY/);
  offline = false;
  const packet = await s.packet();
  s.restart();
  await s.packet();
  assert.deepEqual(seen, ['a31', 'b31', 'a31', 'b31', 'a30', 'b30', 'b30']);
  const { frameKey } = await s.move('ready');
  const url = await revealFrame(Uint8Array.from(packet).buffer, frameKey);
  try { assert.equal(await (await fetch(url)).text(), 'ok'); }
  finally { URL.revokeObjectURL(url); }
  await s.move('shown');
  await assert.rejects(s.packet(), /WRONG_PHASE/);
  assert.equal((await s.move('skip')).feedback.title, movies[30].title);
});

test('three seconds of loading and stable delivery delay preserve the full timer and score', async t => {
  for (const delay of [0, 100, 300]) {
    const s = await fixture(t);
    await s.move('reward', { item: 'directors_cut' });
    await s.packet();
    s.tick(3000);
    await s.move('ready');
    s.restart();
    s.tick(delay);
    assert.equal((await s.move('shown')).remainingMs, 17000);
    s.tick(1500);
    s.restart();
    const answer = await s.move('answer', { text: movies.at(-1).title });
    assert.equal(answer.feedback.elapsed, 1500);
    assert.equal(answer.state.score, 5000);
    s.restart();
    assert.deepEqual(await s.repeat(), JSON.parse(JSON.stringify(answer)));
  }
});

test('a removed movie expires its own question without blocking recovery', async t => {
  const s = await fixture(t);
  await s.move('reward', { item: 'golden_ticket' });
  s.catalog.pop();
  s.restart();
  await assert.rejects(s.packet(), /SESSION_EXPIRED/);
});

test('delayed display and restart cannot renew the deadline', async t => {
  const s = await fixture(t);
  await s.move('reward', { item: 'golden_ticket' });
  await s.packet();
  await s.move('ready');
  s.tick(2500);
  assert.equal((await s.move('shown')).remainingMs, 13000);
  s.tick(13001);
  s.restart();
  const late = await s.move('answer', { text: movies.at(-1).title });
  assert.equal(late.feedback.outcome, 'timeout');
  assert.equal(late.state.health, 80);
});

test('event choices, boss damage and ordinary counters survive restarts', async t => {
  const s = await fixture(t, { mode: 'endless' });
  let before, count = 0, events = 0;
  while (s.view.completed < 20 && count < 26) {
    switch (s.view.phase) {
      case 'reward': await s.move('reward', { item: 'golden_ticket' }); break;
      case 'event':
        s.restart();
        assert.deepEqual((await s.repeat()).event, s.view.event);
        events++;
        await s.move('event', { index: -1, ids: [] });
        break;
      case 'boss-intro':
        before = s.view.state.score;
        await s.move('boss');
        break;
      case 'event-result': case 'feedback': case 'battle-feedback':
        await s.move('next');
        break;
      case 'frame':
        await s.packet();
        await s.move('ready');
        await s.move('shown');
        s.restart();
        await s.move('answer', { text: movies.at(-1 - count++).title });
        break;
      default: assert.fail(s.view.phase);
    }
  }
  assert.equal(events, 2);
  assert.equal(count, 24);
  assert.equal(s.view.state.correct, 19);
  assert.equal(s.view.state.score - before, 50000);
  s.restart();
  assert.deepEqual((await s.repeat()).fight, s.view.fight);
  await s.move('next');
});

test('a pending result recovers once, including its confirmation and original id', async t => {
  const added = [];
  const s = await fixture(t, { store: {
    async add(row) { added.push(row.id); if (added.length === 1) throw Error('offline'); },
    async list() { return []; }
  } });
  for (let i = 0; i < 5; i++) {
    if (i) await s.move('next');
    if (s.view.phase === 'reward') await s.move('reward', { item: 'golden_ticket' });
    await s.packet();
    await s.move('ready');
    await s.move('shown');
    await s.move('skip');
  }
  const { id, saved } = s.view.receipt;
  assert.equal(saved, false);
  s.restart();
  assert.equal((await s.retry(id)).saved, true);
  s.restart();
  assert.equal((await s.retry(id)).saved, true);
  assert.deepEqual(added, [id, id]);
});

test('frame service accepts only catalog hosts, distinguishes missing and transient responses', async () => {
  const base = 'https://avatars.mds.yandex.net/get-kinopoisk-image/1';
  const unexpected = () => assert.fail('unexpected fetch');
  await assert.rejects(fetchStill('https://example.test/get-kinopoisk-image/1', unexpected), /Disallowed/);
  await assert.rejects(fetchStill(base.replace('https:', 'http:'), unexpected), /Disallowed/);
  assert.equal(await fetchStill(base, (_, options) => {
    assert.equal(options.redirect, 'error');
    return new Response(null, { status: 404 });
  }), null);
  await assert.rejects(fetchStill(base, () => new Response(null, { status: 503 })), /Unavailable/);
});
