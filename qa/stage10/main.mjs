import assert from 'node:assert/strict';
import { fork, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect, seed, health } from './database.mjs';
import { round, watch, recover } from './metrics.mjs';
import { clients, play } from './players.mjs';

const suite = process.argv[2];
const log = (label, data) => console.log(JSON.stringify({ utc:new Date().toISOString(), label, ...data }));
const admin = await connect();
await seed(admin);
const lab = { port: null };
const socket = process.env.CINEBATTLE_FRAME_SOCKET;
assert.equal(socket, '/run/user/' + process.getuid() + '/' + process.cwd().split('/').pop() + '.sock');
const ask = async (child, request) => {
  const reply = once(child, 'message', { signal: AbortSignal.timeout(5000) });
  child.send(request);
  const [msg] = await reply;
  assert.equal(msg.type, request);
  delete msg.type;
  return msg;
};
async function terminate(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const exited = once(child,'exit');
  child.kill('SIGKILL');
  await exited;
}
async function restart() {
  const start = performance.now();
  await terminate(lab.backend);
  lab.backend = fork('qa/stage10/backend.mjs', [], { execArgv:['--expose-gc','--max-old-space-size=384'] });
  const [msg] = await once(lab.backend,'message', { signal:AbortSignal.timeout(15000) });
  assert.equal(msg.type,'port');
  lab.port = msg.port;
  return round(performance.now()-start);
}
async function service() {
  lab.frames = fork('server/frame-service.js', [], {
    execArgv:['--expose-gc','--max-old-space-size=256','--import','./qa/stage10/fixtures.mjs']
  });
  for (let i=0; i<100 && !existsSync(socket); i++) await sleep(30);
  assert.ok(existsSync(socket));
}
function healthy() {
  const status = JSON.parse(execFileSync('cinebattle-status'));
  assert.equal(status.status, 'OK');
  assert.ok(status.available_mib > 1600 && status.disk_free_gib > 5 && status.backup_age_h < 26);
  for (const name of ['cinebattle','cinebattle-frames','postgresql@16-main','nginx']) {
    execFileSync('systemctl',['is-active','--quiet',name]);
  }
}
let group = 0;
async function measure(label, run) {
  healthy();
  const c = clients(lab, ++group);
  const workers = [lab.backend,lab.frames];
  await Promise.all(workers.map(child => ask(child,'begin')));
  const stop = watch();
  try {
    await run(c);
    const host = stop();
    const [api, frames] = await Promise.all(workers.map(child => ask(child,'end')));
    const http = c.report();
    await c.verify(admin);
    const pg = await health(admin);
    const idle = await recover();
    const mem = await Promise.all(workers.map(child => ask(child,'collect')));
    log(label, { host, api, frames, http, pg, idle, mem });
    assert.ok(!pg.deadlocks && !pg.blocked && !api.errors && !frames.active);
    assert.ok((host.seconds < 1 || (host.cpu < 65 && host.wait < 25)) &&
      host.minMiB > 1600 && api.rss < 500 && frames.rss < 500);
    if (http.actions) assert.ok(http.actions[2] < 250 && http.frame[2] < 1200 && http.lost[2] < 100);
    healthy();
    return { frames, http };
  } finally { stop(); c.close(); }
}

try {
  healthy();
  log('baseline', { idle:await recover(), pg:await health(admin) });
  if (suite === 'database') {
    await (await import('./storage.mjs')).exercise(admin,log);
  } else {
    await service();
    await restart();
    if (suite === 'fault') {
      await (await import('./fault.mjs')).exercise(admin,lab,restart,log);
    } else {
      await measure('warmup',async c => {
        const p = c.player(0,'classic');
        await p.start(); await p.next(); await p.answer('correct',true); await p.cancel();
      });
      const levels = { small:[1,5,10], medium:[20,30,50], large:[100] };
      if (suite in levels) {
        for (const n of levels[suite]) await measure('players-' + n, c => play(c,n));
      } else if (suite === 'heavy') {
        for (const n of [20,50,100]) {
          const { frames, http } = await measure('heavy-' + n, c => play(c,n));
          if (frames.rejected || frames.peak >= 12 || http.status[503]) break;
        }
      } else if (suite === 'long') {
        await measure('bosses', c => play(c,10,true));
      } else if (suite === 'memory') {
        const { DatabaseSync } = await import('node:sqlite');
        const db = new DatabaseSync(process.env.CINEBATTLE_SESSION_DB, { readOnly:true });
        const counts = db.prepare('SELECT kind,count(*) AS n FROM checkpoints GROUP BY kind');
        const snapshot = async label => {
          const checkpoints = Object.fromEntries(counts.all().map(row => [row.kind,row.n]));
          const mem = await Promise.all([lab.backend,lab.frames].map(child => ask(child,'collect')));
          log(label,{checkpoints,mem});
          return checkpoints;
        };
        await snapshot('empty');
        for (let i=1;i<=3;i++) {
          await measure('wave-' + i,c=>play(c,50));
          assert.equal((await snapshot('held-' + i)).game,i*50);
        }
        // Check real 5-minute retention and the 30-second expiration sweep, with no clock overrides.
        for (let i=1;i<=11;i++) {
          await sleep(30500);
          healthy();
          if (!Object.keys(await snapshot('expiry-' + i)).length) break;
        }
        assert.deepEqual(counts.all(),[]);
        db.close();
      } else if (suite === 'burst') {
        await (await import('./burst.mjs')).exercise(measure,log);
      } else assert.equal(suite,'smoke');
    }
  }
  log('complete', { suite, pg:await health(admin) });
} finally {
  await terminate(lab.backend);
  await terminate(lab.frames);
  await admin.end();
}
