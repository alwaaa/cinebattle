import { readFile } from 'node:fs/promises';
import { catalogAnswerAliases } from './catalog-answers.js';

export async function migrateCatalog(db) {
  const sql = await readFile(new URL('./migrations/001-movie-catalog.sql', import.meta.url), 'utf8');
  await db.query(sql);
  const votes = await readFile(new URL('./migrations/004-kinopoisk-votes.sql', import.meta.url), 'utf8');
  await db.query(votes);
}

export async function listCatalog(db, { includeInactive = false } = {}) {
  const joinFrames = includeInactive
    ? 'LEFT JOIN movie_frames f ON m.id = f.movie_id AND f.active'
    : 'JOIN movie_frames f ON m.id = f.movie_id WHERE m.active AND f.active';
  const { rows } = await db.query(`
    SELECT m.kinopoisk_id AS "kinopoiskId", m.title_ru AS title, m.year,
      m.title_original AS original, m.title_en AS english,
      ARRAY(SELECT DISTINCT a FROM unnest(array_cat(m.aliases,
        ARRAY[m.title_ru, m.title_original, m.title_en])) AS a
        WHERE a IS NOT NULL AND length(trim(a)) > 0) AS aliases,
      COALESCE(array_agg(f.image_url ORDER BY f.id) FILTER (WHERE f.id IS NOT NULL), '{}') AS frames,
      (m.active AND count(f.id) > 0) AS playable
    FROM movies m ${joinFrames}
    GROUP BY m.id ORDER BY m.id
  `);
  return rows.map(({ kinopoiskId, title, original, english, year, aliases, frames, playable }) => ({
    kinopoiskId, title, year, frames,
    aliases: catalogAnswerAliases(kinopoiskId, aliases, [title, original, english].filter(Boolean)),
    ...(includeInactive ? { playable } : {})
  }));
}

export async function importedIds(db) {
  const { rows } = await db.query(`
    SELECT kinopoisk_id FROM movies m WHERE active
    AND EXISTS (SELECT 1 FROM movie_frames f WHERE f.movie_id = m.id AND f.active)
  `);
  return new Set(rows.map(row => row.kinopoisk_id));
}

export async function existingMovieIds(db) {
  const { rows } = await db.query('SELECT kinopoisk_id FROM movies');
  return new Set(rows.map(row => row.kinopoisk_id));
}

export async function saveMovie(db, movie, frames, target) {
  if (!frames.length) throw new Error('Cannot save a film without frames');
  await db.query('BEGIN');
  try {
    // Transaction-scoped lock works with Neon's transaction-mode pooler.
    await db.query('SELECT pg_advisory_xact_lock(812237551)');
    const ids = await importedIds(db);
    if (ids.size >= target || ids.has(movie.kinopoiskId)) {
      await db.query('COMMIT');
      return { saved: false, ids };
    }
    const { rows: [inserted] } = await db.query(`
      INSERT INTO movies (kinopoisk_id, title_ru, title_original, title_en, aliases, year,
        rating_kinopoisk, rating_imdb, genres, active)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true)
      ON CONFLICT (kinopoisk_id) DO NOTHING
      RETURNING id
    `, [movie.kinopoiskId, movie.title, movie.original, movie.english, movie.aliases,
      movie.year, movie.ratingKinopoisk, movie.ratingImdb, movie.genres]);
    if (!inserted) {
      await db.query('COMMIT');
      return { saved: false, ids };
    }
    const { id } = inserted;
    for (const frame of frames) {
      await db.query(`
        INSERT INTO movie_frames (movie_id,image_url,preview_url,active) VALUES ($1,$2,$3,true)
        ON CONFLICT (movie_id,image_url) DO UPDATE SET preview_url=EXCLUDED.preview_url, active=true
      `, [id, frame.url, frame.preview]);
    }
    await db.query('COMMIT');
    ids.add(movie.kinopoiskId);
    return { saved: true, ids };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

export async function catalogStats(db) {
  const { rows: [stats] } = await db.query(`
    SELECT count(DISTINCT m.id)::int AS movies, count(f.id)::int AS frames
    FROM movies m JOIN movie_frames f ON f.movie_id=m.id
    WHERE m.active AND f.active
  `);
  return stats;
}
