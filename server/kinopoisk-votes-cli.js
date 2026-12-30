import pg from 'pg';
import { loadLocalEnv } from './env.js';
import { createKinopoiskClient } from './kinopoisk.js';
import { reserveKinopoiskRequest } from './kinopoisk-quota.js';
import { enrichKinopoiskVotes } from './kinopoisk-votes.js';

async function main(args) {
  const budget = args.length === 0 ? 5 : Number(args[1]);
  if ((args.length && (args.length !== 2 || args[0] !== '--budget')) ||
      !Number.isInteger(budget) || budget < 1 || budget > 500) {
    console.error('Укажите --budget с целым числом от 1 до 500.');
    return 1;
  }

  loadLocalEnv();
  const { DATABASE_URL, KINOPOISK_API_KEY } = process.env;
  if (!DATABASE_URL || !KINOPOISK_API_KEY) {
    console.error('Укажите DATABASE_URL и KINOPOISK_API_KEY в окружении или .env.');
    return 1;
  }

  const pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 10000, max: 2 });
  let db, quotaDb;
  try {
    db = await pool.connect();
    // Commit request usage independently of the movie transaction, before each API call.
    quotaDb = await pool.connect();
    const api = createKinopoiskClient({ key: KINOPOISK_API_KEY, budget, maxAttempts: 1,
      reserveRequest: () => reserveKinopoiskRequest(quotaDb) });
    const stats = await enrichKinopoiskVotes({ db, api, budget });
    return stats.stopped ? Number(stats.stopped.kind !== 'limit') : Number(stats.failed > 0);
  } catch (error) {
    if (error.code === '42703' || error.code === '42P01') {
      console.error('Схема базы не обновлена. Выполните npm run catalog:migrate.');
    } else {
      console.error('Ошибка подключения к PostgreSQL или выполнения запроса.', error.code ?? error.name);
    }
    return 1;
  } finally {
    quotaDb?.release();
    db?.release();
    await pool.end();
  }
}

main(process.argv.slice(2)).then(code => {
  process.exitCode = code;
}).catch(error => {
  console.error('Ошибка запуска скрипта.', error.code ?? error.name);
  process.exitCode = 1;
});
