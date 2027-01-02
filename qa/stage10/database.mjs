import assert from 'node:assert/strict';
import { createPostgresPool, createPostgresStore } from '../../server/postgres-store.js';
import { migrateCatalog } from '../../server/catalog-store.js';
import { stats } from './metrics.mjs';

export async function connect() {
  const { PGDATABASE, PGHOST, PGPORT } = process.env;
  assert.match(PGDATABASE ?? '', /^qa10_[a-z]+$/);
  assert.match(PGHOST ?? '', /^\/tmp\/cinebattle10\.[A-Za-z0-9]{8}$/);
  assert.equal(PGHOST, process.cwd());
  assert.equal(PGPORT, '55432');
  const pool = createPostgresPool();
  const { rows: [info] } = await pool.query(`SELECT current_database() AS name,
    current_setting('data_directory') AS dir, current_setting('listen_addresses') AS address,
    current_setting('fsync') AS fsync, current_setting('synchronous_commit') AS sync`);
  assert.deepEqual(info, { name: PGDATABASE, dir: PGHOST + '/db', address: '', fsync: 'on', sync: 'on' });
  return pool;
}

export async function seed(pool) {
  await migrateCatalog(pool);
  await pool.query(`INSERT INTO movies (kinopoisk_id,title_ru,title_original,aliases,year)
    SELECT 9000000+i, 'Фильм '||i, 'Movie '||i, ARRAY['Кинолента '||i], 1980+i%45
    FROM generate_series(1,1300) i`);
  await pool.query(`INSERT INTO movie_frames (movie_id,image_url)
    SELECT id, 'https://avatars.mds.yandex.net/get-kinopoisk-image/qa10/'|| id ||'/'|| j
    FROM movies CROSS JOIN generate_series(1,5) j WHERE j<5 OR id<=1210`);
  await createPostgresStore(null,pool).list();
}

// Duration includes waiting for a client. Only the lab pool is instrumented.
export function measurePool(pool) {
  let samples, peak, waiting, errors;
  function reset() { samples = {}; peak = waiting = errors = 0; }
  reset();
  const query = pool.query.bind(pool);
  pool.query = async (text, args) => {
    const start = performance.now();
    const label = text.includes('INSERT INTO game_results') ? 'write' : text.includes('WITH top') ? 'page'
      : text.includes('FROM game_results') ? 'list' : 'other';
    try {
      const result = query(text, args);
      peak = Math.max(peak, pool.totalCount);
      waiting = Math.max(waiting, pool.waitingCount);
      return await result;
    } catch (e) { errors++; throw e; }
    finally { (samples[label] ??= []).push(performance.now()-start); }
  };
  return { reset, snapshot: () => ({ peak, waiting, idle: pool.idleCount, errors,
    sql: Object.fromEntries(Object.entries(samples).map(([k,v]) => [k,stats(v)])) }) };
}

export async function health(pool) {
  return (await pool.query(`SELECT deadlocks::int, temp_bytes::bigint, numbackends,
    (SELECT count(*)::int FROM pg_locks WHERE NOT granted AND database=datid) AS blocked,
    (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock') AS locks
    FROM pg_stat_database WHERE datname=current_database()`)).rows[0];
}
