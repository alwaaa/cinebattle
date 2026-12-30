import { mkdir, readFile, writeFile } from 'node:fs/promises';
import pg from 'pg';
import { loadLocalEnv } from './env.js';
import { listCatalog } from './catalog-store.js';
import { reviewFranchises } from './franchise-review.js';

async function readDatabase() {
  loadLocalEnv();
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing');
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
  try {
    await db.connect();
    await db.query('BEGIN READ ONLY');
    return await listCatalog(db, { includeInactive: true });
  } finally {
    await db.end();
  }
}

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--file')) {
  throw new Error('Usage: npm run catalog:franchises [-- --file data/catalog.json]');
}
const file = args[1];
const movies = file ? JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) : await readDatabase();
const groups = reviewFranchises(movies);
const count = new Set(groups.flatMap(g => [...g.films.keys()])).size;
const summary = `Проверено фильмов: ${movies.length}. Групп: ${groups.length}. Фильмов в группах: ${count}.`;
const lines = ['# Проверка франшиз', '', summary, '', 'Источник — ' + (file ?? 'PostgreSQL'), '',
  'Проверьте каждую связь. Отметки в отчёте не меняют игру. При повторном запуске отчёт перезаписывается.', ''];
for (const g of groups) {
  lines.push(`## ${g.name} · ${g.existing ? 'дополнение' : 'новая группа'}`, '',
    [...g.reasons].join(', ') || 'Совпадают названия. Возможны разные экранизации или одноимённые фильмы.', '');
  for (const [id, m] of g.films) {
    lines.push(`- [ ] ${m.title} (${m.year ?? 'год неизвестен'}) · ID ${id}${m.playable === false ? ' · вне игры' : ''}`);
  }
  lines.push('');
}
await mkdir('data', { recursive: true });
await writeFile('data/franchise-review.md', lines.join('\n'));
console.log(summary, 'data/franchise-review.md');
