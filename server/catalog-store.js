import { readFile } from 'node:fs/promises';

export async function migrateCatalog(db) {
  const sql = await readFile(new URL('./migrations/001-movie-catalog.sql', import.meta.url), 'utf8');
  await db.query(sql);
}

export async function listCatalog(db) {
  const { rows } = await db.query(`
    SELECT m.id, m.title_ru AS title, m.year,
      ARRAY(SELECT DISTINCT a FROM unnest(array_cat(m.aliases,
        ARRAY[m.title_ru, m.title_original, m.title_en])) AS a
        WHERE a IS NOT NULL AND length(trim(a)) > 0) AS aliases,
      array_agg(f.image_url ORDER BY f.id) AS frames
    FROM movies m JOIN movie_frames f ON m.id = f.movie_id
    WHERE m.active AND f.active
    GROUP BY m.id ORDER BY m.id
  `);
  return rows.map(({ id, ...movie }) => movie);
}

export async function importedIds(db) {
  const { rows } = await db.query(`
    SELECT kinopoisk_id FROM movies m WHERE active
    AND EXISTS (SELECT 1 FROM movie_frames f WHERE f.movie_id = m.id AND f.active)
  `);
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
    const { rows: [{ id }] } = await db.query(`
      INSERT INTO movies (kinopoisk_id, title_ru, title_original, title_en, aliases, year,
        rating_kinopoisk, rating_imdb, genres, active)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true)
      ON CONFLICT (kinopoisk_id) DO UPDATE SET title_ru=EXCLUDED.title_ru,
        title_original=EXCLUDED.title_original, title_en=EXCLUDED.title_en,
        aliases=EXCLUDED.aliases, year=EXCLUDED.year, rating_kinopoisk=EXCLUDED.rating_kinopoisk,
        rating_imdb=EXCLUDED.rating_imdb, genres=EXCLUDED.genres, imported_at=now(), active=true
      RETURNING id
    `, [movie.kinopoiskId, movie.title, movie.original, movie.english, movie.aliases,
      movie.year, movie.ratingKinopoisk, movie.ratingImdb, movie.genres]);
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
