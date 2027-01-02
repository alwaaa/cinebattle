import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createPostgresStore } from '../../server/postgres-store.js';
import { connect, health, measurePool } from './database.mjs';
import { watch, recover, stats, round } from './metrics.mjs';

export async function exercise(admin,log) {
  const pool = await connect();
  const meter = measurePool(pool);
  const store = createPostgresStore(null,pool);
  const modes = ['classic','endless'];
  try {
    await store.list();
    let seeded = 0;
    for (const size of [100,10000,100000]) {
      const stop = watch();
      const seedStart = performance.now();
      while (seeded < size) {
        const to = Math.min(seeded+2000,size);
        await admin.query(`INSERT INTO game_results
          (id,nickname,anonymous,score,health,mode,completed_rounds,items)
          SELECT 'r'||i,'fixture'||i,false,(i%77)*1000,CASE WHEN i%2=0 THEN 20*(i%6) ELSE 0 END,
          CASE WHEN i%2=0 THEN 'classic' ELSE 'endless' END,10,
          '["golden_ticket","vip_ticket","premiere","perfect_take","oscar"]'::jsonb
          FROM generate_series($1::int,$2::int) i`,[seeded+1,to]);
        seeded = to;
        await sleep(20);
      }
      await admin.query('ANALYZE game_results');
      const seedMs = round(performance.now()-seedStart);
      const explain = await admin.query(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT * FROM game_results
        WHERE mode='classic' ORDER BY score DESC,health DESC,created_at,id LIMIT 100`);
      const plan = explain.rows[0]['QUERY PLAN'][0];
      meter.reset();
      for (let k=0;k<40;k++) {
        await store.list(modes[k%2]);
        await store.listPage(1+k%5,modes[k%2]);
      }
      const serial = meter.snapshot();
      const host = stop();
      log('size-' + size,{ seedMs, serial, host, plan:plan.Plan.Plans[0]['Node Type'],
        execution: plan['Execution Time'], idle:await recover() });
      assert.ok(!serial.errors && host.minMiB > 1600 && host.cpu < 70);
    }

    const stop = watch();
    let polling = true, samples = 0, lockWaits = 0, blocked = 0, connections = 0;
    async function poll() {
      while (polling) {
        const h = await health(admin);
        samples++;
        connections = Math.max(connections,h.numbackends);
        lockWaits = Math.max(lockWaits,h.locks);
        blocked = Math.max(blocked,h.blocked);
        await sleep(10);
      }
    }
    const observer = poll();
    meter.reset();
    const latencies = [];
    // The test intentionally submits an identical insert twice. A second query reads the top 100.
    const expected = new Map();
    for (let wave = 0; wave < 10; wave++) {
      const width = wave === 9 ? 50 : 20;
      const start = performance.now();
      await Promise.all(Array.from({ length:width },async (_,k) => {
        const id = 'finish-' + wave + '-' + k;
        const mode = modes[k%2];
        const row = { id, nickname:id, mode, score:200000+100*(k%5), health:k%2 ? 0 : (k%4)*20,
          anonymous:false, items:['golden_ticket'], completedRounds:10 };
        expected.set(id,row);
        await Promise.all([store.add(row),store.add(row),store.listPage(1,mode)]);
        await store.list(mode);
        latencies.push(performance.now()-start);
      }));
      await sleep(40);
    }
    polling = false;
    await observer;
    const mixed = meter.snapshot();
    const { rows } = await admin.query(`SELECT id,nickname,score::int,health,mode,anonymous,completed_rounds::int AS "completedRounds",
      items, (extract(epoch from created_at)*1000000)::bigint AS stamp FROM game_results WHERE id LIKE 'finish-%'`);
    assert.equal(rows.length,expected.size);
    for (const {stamp,...row} of rows) {
      assert.deepEqual(row,expected.get(row.id));
      expected.delete(row.id);
    }
    assert.equal(expected.size,0);
    for (const mode of modes) {
      const ordered = rows.filter(r => r.mode===mode).sort((a,b) =>
        b.score-a.score || b.health-a.health || Number(a.stamp)-Number(b.stamp) || (a.id<b.id ? -1 : 1)
      ).slice(0,100).map(row=>row.nickname);
      assert.deepEqual((await store.list(mode)).map(r=>r.nickname),ordered);
      for (let p=1;p<=10;p++)
        assert.deepEqual((await store.listPage(p,mode)).entries.map(r=>r.nickname),ordered.slice((p-1)*10,p*10));
    }
    const counts = (await admin.query('SELECT count(*)::int AS n,count(DISTINCT id)::int AS unique FROM game_results')).rows[0];
    assert.equal(counts.n,100000+rows.length);
    assert.equal(counts.n,counts.unique);
    const host = stop();
    const idle = await recover();
    const pg = await health(admin);
    log('parallel-sql',{host, idle, pg, samples, connections, blocked, lockWaits, counts, mixed, batch:stats(latencies)});
    assert.ok(!pg.deadlocks && !mixed.errors && pool.waitingCount===0);
  } finally { await store.close(); }
}
