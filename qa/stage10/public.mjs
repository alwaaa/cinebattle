// Explicit opt-in. Only two anonymous games, at most two frames each. Never finish a game.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { revealFrame } from '../../src/session-api.js';

const probe = process.argv[2];
assert.ok(['read', 'play'].includes(probe));
const report = [];
async function request(path, data, mode, action) {
  const start = performance.now();
  const res = await fetch('https://2.26.99.254' + path, {
    redirect: 'error', signal: AbortSignal.timeout(20000),
    ...(data && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  });
  const bytes = await res.arrayBuffer();
  report.push({ mode, action, status: res.status, ms: Math.round(performance.now() - start), bytes: bytes.byteLength });
  assert.equal(res.status, 200);
  if (action === 'frame' || path === '/') return bytes;
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function play(mode) {
  const game = (action, data) => request('/api/game/' + action, data, mode, data.action ?? action);
  let { token, ...view } = await game('start', { mode, anonymous: true });
  const current = () => ({ token, version: view.version });
  const act = async (action, fields) => { view = await game('act', { ...current(), action, ...fields }); };
  try {
    const item = view.offer.find(id => !['blood_contract', 'devils_deal', 'burning_ticket'].includes(id));
    if (!item) return;
    await act('reward', { item });
    for (let n = 0; n < 2; n++) {
      assert.ok(view.phase === 'frame' && view.sealed && view.completed === n && view.state.health >= 70);
      const packet = await game('frame', current());
      await act('ready');
      const image = await revealFrame(packet, view.frameKey);
      URL.revokeObjectURL(image);
      await act('shown');
      report.at(-1).lostMs = Math.round(view.durationMs - view.remainingMs);
      await sleep(1550);
      await act('skip');
      assert.ok(view.phase === 'feedback' && view.feedback.outcome === 'skip');
      if (!n) await act('next');
    }
  } finally {
    await act('cancel');
    assert.ok(view.cancelled);
  }
}
try {
  await request('/', null, null, 'home');
  const catalog = await request('/api/movies', null, null, 'catalog');
  console.log(JSON.stringify({ utc: new Date().toISOString(), catalog }));
  for (const mode of ['classic', 'endless']) {
    const rows = await request('/api/leaderboard?mode=' + mode, null, mode, 'list');
    assert.ok(rows.every((r, i) => !i || rows[i - 1].score >= r.score));
    console.log(JSON.stringify({ mode, rows: rows.length }));
  }
  if (probe === 'play') {
    const runs = await Promise.allSettled([play('classic'), sleep(350).then(() => play('endless'))]);
    for (const run of runs) if (run.status === 'rejected') throw run.reason;
  }
} finally {
  console.log(JSON.stringify(report));
}
