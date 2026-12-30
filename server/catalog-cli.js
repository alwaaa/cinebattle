import pg from 'pg';
import { loadLocalEnv } from './env.js';
import { catalogStats, importedIds, existingMovieIds, listCatalog, migrateCatalog, saveMovie } from './catalog-store.js';
import { createKinopoiskClient, importCatalog } from './kinopoisk.js';
import { reserveKinopoiskRequest } from './kinopoisk-quota.js';
import { auditAnswers } from './answer-audit.js';

function parseOptions(args) {
  const options = { target: 100, budget: 450, intervalMs: 250, framesPerFilm: 5,
    fromYear: 1980, toYear: new Date().getFullYear(), minRating: 6, maxPages: 20 };
  const names = {
    '--target': ['target', 1, 100000], '--budget': ['budget', 1, 500],
    '--interval-ms': ['intervalMs', 0, 10000], '--frames': ['framesPerFilm', 1, 5],
    '--from-year': ['fromYear', 1888, 2100], '--to-year': ['toYear', 1888, 2100],
    '--min-rating': ['minRating', 0, 10], '--max-pages': ['maxPages', 1, 20]
  };
  for (let i = 0; i < args.length; i += 2) {
    const spec = names[args[i]];
    const value = Number(args[i + 1]);
    if (!spec || !Number.isInteger(value) || value < spec[1] || value > spec[2]) throw new Error('Invalid import options');
    options[spec[0]] = value;
  }
  if (options.fromYear > options.toYear) throw new Error('Invalid year range');
  return options;
}

async function main() {
  loadLocalEnv();
  const [command, ...args] = process.argv.slice(2);
  if (!['migrate', 'import', 'stats', 'audit'].includes(command)) throw new Error('Invalid catalog command');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing');
  if (command === 'import' && !process.env.KINOPOISK_API_KEY) throw new Error('KINOPOISK_API_KEY missing');
  const options = parseOptions(args);
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000, max: 1 });
  let db;
  try {
    db = await pool.connect();
    if (command === 'audit') {
      await db.query('BEGIN READ ONLY');
      try {
        const catalog = await listCatalog(db, { includeInactive: true });
        console.log(JSON.stringify(auditAnswers(catalog), null, 2));
      } finally {
        await db.query('ROLLBACK');
      }
      return;
    }
    if (command === 'migrate') {
      await migrateCatalog(db);
      console.log('Catalog migration complete');
    } else if (command === 'import') {
      const api = createKinopoiskClient({ key: process.env.KINOPOISK_API_KEY, ...options,
        reserveRequest: () => reserveKinopoiskRequest(db) });
      const ids = await importedIds(db);
      const existingIds = await existingMovieIds(db);
      const stats = await importCatalog({ api, ids, existingIds, save: (movie, frames) => saveMovie(db, movie, frames, options.target), ...options });
      console.log(JSON.stringify(stats, null, 2));
      if (stats.total < options.target || stats.errors) process.exitCode = 1;
    }
    console.log('Catalog active:', await catalogStats(db));
  } finally {
    db?.release();
    await pool.end();
  }
}

main().catch(error => {
  // Avoid printing connection strings, credentials or request headers.
  console.error('Catalog command failed:', error.code ?? ([
    'Invalid import options', 'Invalid year range', 'DATABASE_URL missing', 'KINOPOISK_API_KEY missing',
    'Invalid catalog command'
  ].includes(error.message) ? error.message : error.name));
  process.exitCode = 1;
});
