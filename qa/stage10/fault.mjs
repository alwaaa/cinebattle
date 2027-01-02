import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { clients } from './players.mjs';
import { watch, recover, round } from './metrics.mjs';

export async function exercise(admin,lab,restart,log) {
  const c = clients(lab,1);
  const stop = watch();
  const states = () => {
    const db = new DatabaseSync(process.env.CINEBATTLE_SESSION_DB, { readOnly:true });
    try {
      assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
      return Object.fromEntries(db.prepare('SELECT kind,count(*) AS n FROM checkpoints GROUP BY kind').all()
        .map(row=>[row.kind,row.n]));
    } finally { db.close(); }
  };
  const recoveries = [];
  async function reboot(check) {
    const t = performance.now();
    const listen = await restart();
    await check();
    recoveries.push({ listen, usable:round(performance.now()-t) });
  }
  try {
    const players = Array.from({length:10},(_,i)=>c.player(i,'classic'));
    const together = f => Promise.all(players.map(f));
    await together(p=>p.start());
    await together((p,i)=>p.next(i===0 ? 850 : 0));
    const loss = round(players[0].view.durationMs-players[0].view.remainingMs);
    assert.ok(loss>=350 && loss<900);
    const before = states();
    assert.equal(before.game,10);
    await reboot(()=>together(p=>p.repeat()));
    await together(p=>p.answer('correct',true));
    await together(p=>p.stale());
    for (let j=1;j<9;j++) {
      await together(p=>p.next());
      await together(p=>p.answer('correct'));
    }
    await together(p=>p.next());
    // Simulate a real SQL write error in the disposable cluster only.
    await admin.query("ALTER TABLE game_results ADD CONSTRAINT qa_offline CHECK (nickname NOT LIKE 'qa10-1-%')");
    await together(p=>p.answer('correct',true));
    assert.ok(players.every(p=>p.view.phase==='finished' && !p.view.receipt.saved));
    const pending = states();
    assert.equal(pending.pending,10);
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM game_results')).rows[0].n,0);
    await admin.query('ALTER TABLE game_results DROP CONSTRAINT qa_offline');
    await reboot(async () => {
      for (let i=0;i<100 && states().pending;i++) await sleep(50);
      assert.equal(states().done,10);
    });
    const check = async () => {
      const receipts = await together(p=>p.retry());
      assert.ok(receipts.every(r=>r.saved));
      const ids = players.map(p=>p.view.receipt.id);
      assert.equal(new Set(ids).size,10);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM game_results WHERE id=ANY($1)',[ids])).rows[0].n,10);
    };
    await check();
    await reboot(check);
    await c.verify(admin);
    const done = states();
    const late = c.player(10,'endless');
    await late.start(); await late.next();
    const duration = late.view.durationMs;
    await sleep(duration+200);
    await late.answer('timeout');
    const elapsed = round(late.view.feedback.elapsed);
    await late.cancel();
    log('fault',{host:stop(),before,pending,done,loss,recoveries,duration,elapsed,http:c.report(),idle:await recover()});
  } finally { stop(); c.close(); }
}
