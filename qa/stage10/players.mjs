import assert from 'node:assert/strict';
import { request, Agent } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { revealFrame } from '../../src/session-api.js';
import { stats } from './metrics.mjs';

export function clients(api, group) {
  const agent = new Agent({ keepAlive: true, maxSockets: 3, maxTotalSockets: 150 });
  const latency = {}, status = {}, counters = {}, expected = new Map(), tokens = new Set();
  const add = (name, value = 1) => { counters[name] = (counters[name] ?? 0) + value; };
  const time = (name, ms) => (latency[name] ??= []).push(ms);

  function player(i, mode) {
    const nickname = 'qa10-' + group + '-' + i;
    const items = [], seen = new Set();
    let token, view, last, title, shown;
    async function send(path, data, want = 200) {
      const body = data && JSON.stringify(data);
      const start = performance.now();
      const response = await new Promise((resolve, reject) => {
        const req = request({
          host: '127.0.0.1', port: api.port, localAddress: '127.10.' + group + '.' + (i+1), path: '/api/' + path,
          agent, method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(6000),
          headers: body && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
        }, resolve);
        req.on('error', reject);
        req.end(body);
      });
      const chunks = [];
      for await (const part of response) chunks.push(part);
      const bytes = Buffer.concat(chunks);
      const elapsed = performance.now() - start;
      const name = data?.action ?? path.split('/').pop().split('?')[0];
      time(name, elapsed);
      if (path === 'game/act') time('actions', elapsed);
      time('api', elapsed);
      const code = response.statusCode;
      status[code] = (status[code] ?? 0) + 1;
      assert.ok([want].flat().includes(code), name + ' HTTP ' + code);
      add('payload', bytes.length);
      if (code !== 200) return code;
      if (name === 'frame') {
        add('frameBytes', bytes.length);
        return bytes;
      }
      return JSON.parse(bytes.toString());
    }
    const current = () => ({ token, version: view.version });
    async function move(action, fields, duplicate = false) {
      last = { ...current(), action, ...fields };
      const requests = [send('game/act', last)];
      if (duplicate) requests.push(send('game/act', last));
      const [next, copy] = await Promise.all(requests);
      if (copy) { assert.deepEqual(copy, next); add('copies'); }
      assert.equal(next.version, view.version+1);
      view = next;
      return view;
    }
    async function advance() {
      while (view.phase !== 'frame') {
        switch (view.phase) {
          case 'reward': {
            const item = view.offer.find(id => !['blood_contract','devils_deal','burning_ticket',
              'vip_ticket','low_budget','second_take','season_pass','stunt_double','combo_pack',
              'big_popcorn','popcorn','stunt_medkit','race_against_time'].includes(id))
              ?? view.offer.find(id => !['blood_contract','devils_deal'].includes(id));
            items.push(item);
            await move('reward', { item });
            break;
          }
          case 'event':
            await move('event', { index: -1, ids: [] });
            break;
          case 'boss-intro': await move('boss'); break;
          case 'feedback': case 'battle-feedback': case 'event-result': await move('next'); break;
          default: throw Error('unexpected phase ' + view.phase);
        }
      }
      assert.equal(view.sealed, true);
    }
    async function reveal(packet, delay = 0) {
      const { frameKey } = await move('ready');
      const url = await revealFrame(Uint8Array.from(packet).buffer, frameKey);
      let id;
      try {
        const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
        assert.equal(bytes.readUInt16BE(), 0xffd8);
        id = bytes.readUInt32BE(bytes.length - 4);
      } finally { URL.revokeObjectURL(url); }
      assert.ok(id >= 1 && id <= 1300 && !seen.has(id));
      seen.add(id);
      title = 'Фильм ' + id;
      if (delay) await sleep(delay);
      shown = performance.now();
      await move('shown');
      time('lost', view.durationMs - view.remainingMs);
      if (view.fight) assert.equal(view.durationMs, 10000);
    }
    async function answer(kind, duplicate = false) {
      const prev = view;
      const start = performance.now();
      await move(kind === 'skip' ? 'skip' : 'answer',
        kind === 'skip' ? {} : { text: kind === 'mistake' ? 'Ошибка' : title }, duplicate);
      const { feedback, state } = view;
      assert.equal(feedback.title, title);
      assert.equal(feedback.outcome, kind);
      if (kind !== 'timeout') time('clockError', Math.abs(feedback.elapsed - (start-shown)));
      const bonus = view.fight?.reward ? 50000 : 0;
      assert.equal(state.score-prev.state.score, prev.fight ? bonus : feedback.earned);
      assert.equal(state.correct-prev.state.correct, +(!prev.fight && kind === 'correct'));
      if (bonus) add('victories');
      add(kind);
      if (view.phase !== 'finished') return;
      time('finish', performance.now()-start);
      if (view.receipt.saved) add('saved');
      expected.set(nickname, { mode, score: String(state.score), completed_rounds: String(view.completed),
        health: mode === 'endless' ? 0 : state.health, items, anonymous: false });
      add(mode);
    }
    const packet = want => send('game/frame', current(), want);
    return {
      get view() { return view; }, move, advance, packet, reveal, answer,
      async start() {
        ({ token, ...view } = await send('game/start', { mode, anonymous: false, nickname }));
        assert.ok(token && !tokens.has(token));
        tokens.add(token);
        assert.equal(view.version, 0);
      },
      async next(delay = 0) {
        await advance();
        let frame = await packet(process.env.PGDATABASE === 'qa10_heavy' ? [200,503] : 200);
        if (frame === 503) {
          await sleep(500);
          frame = await packet();
        }
        await reveal(frame, delay);
      },
      async repeat() {
        const replay = await send('game/act',last);
        assert.equal(replay.version, view.version);
        assert.deepEqual(replay.state, view.state);
        if (view.phase === 'active') assert.ok(replay.remainingMs < view.remainingMs);
        else assert.deepEqual(replay.feedback, view.feedback);
        return replay;
      },
      stale: () => send('game/act', { ...last, action: 'next' }, 409),
      retry: () => send('game/retry', { id: view.receipt.id }),
      cancel: () => send('game/act', { ...current(), action: 'cancel' }),
      async list() {
        const page = await send('leaderboard?mode=' + mode + '&page=1');
        assert.equal(page.gameMode, mode);
        assert.ok(page.entries.every((e,k,a) => !k || a[k-1].score >= e.score));
      }
    };
  }
  async function verify(pool) {
    const { rows } = await pool.query('SELECT nickname,score,mode,health,completed_rounds,items,anonymous FROM game_results WHERE nickname LIKE $1',
      ['qa10-' + group + '-%']);
    assert.equal(rows.length, expected.size);
    for (const { nickname, ...fields } of rows) {
      assert.deepEqual(fields, expected.get(nickname));
      expected.delete(nickname);
    }
    assert.equal(expected.size, 0);
  }
  return { player, verify, close: () => agent.destroy(),
    report: () => ({ ...counters, status, ...Object.fromEntries(Object.entries(latency).map(([k,v]) => [k,stats(v)])) }) };
}

export async function play(clients, count, deep = false) {
  const pace = deep ? 950 : 4000;
  const start = performance.now();
  await Promise.all(Array.from({ length: count }, async (_,i) => {
    const mode = deep || i%2 ? 'endless' : 'classic';
    const p = clients.player(i,mode);
    const offset = pace * i/count;
    await sleep(offset);
    await p.start();
    for (let j = 0; j < 40; j++) {
      const jitter = j ? ((i*271+j*47+i*j*113)%701 - 350) * (deep ? .3 : 1) : 0;
      await sleep(Math.max(1,start + offset + pace*j + jitter - performance.now()));
      await p.next();
      await sleep(deep ? 150 : 1650 + ((i*83 + j*71)%500));
      const fail = deep ? (p.view.fight ? i%2 : p.view.completed >= 20)
        : mode === 'classic' ? j === 4 : j >= 5;
      await p.answer(fail ? 'mistake' : 'correct', j === 1);
      if (p.view.phase === 'finished') {
        assert.ok(p.view.receipt.saved);
        await p.repeat();
        await p.list();
        return;
      }
    }
    throw Error('unfinished game');
  }));
}
