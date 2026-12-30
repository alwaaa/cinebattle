import { ImportStop } from './kinopoisk.js';

const number = new Intl.NumberFormat('ru-RU');

async function voteStats(db) {
  const { rows: [stats] } = await db.query(`
    SELECT count(*)::int AS total,
      count(kinopoisk_vote_count)::int AS filled,
      count(*) FILTER (WHERE kinopoisk_vote_count < 10000)::int AS under_10000,
      count(*) FILTER (WHERE kinopoisk_vote_count BETWEEN 10000 AND 49999)::int AS from_10000,
      count(*) FILTER (WHERE kinopoisk_vote_count BETWEEN 50000 AND 99999)::int AS from_50000,
      count(*) FILTER (WHERE kinopoisk_vote_count BETWEEN 100000 AND 249999)::int AS from_100000,
      count(*) FILTER (WHERE kinopoisk_vote_count BETWEEN 250000 AND 499999)::int AS from_250000,
      count(*) FILTER (WHERE kinopoisk_vote_count BETWEEN 500000 AND 999999)::int AS from_500000,
      count(*) FILTER (WHERE kinopoisk_vote_count >= 1000000)::int AS from_1000000
    FROM movies
  `);
  return stats;
}

function progress(total, filled) {
  const percent = total ? (100 * filled / total).toFixed(2) : '100.00';
  return `Всего ${total} | Заполнено ${filled} | Осталось ${total - filled} | Готово ${percent}%`;
}

async function fetchVotes(api, kinopoiskId) {
  const film = await api.get('/api/v2.2/films/' + kinopoiskId);
  if (film === null) throw new ImportStop('Фильм отсутствует в API (HTTP 404)', 'film');
  if (film.kinopoiskId !== kinopoiskId) throw new ImportStop('API вернул другой ID фильма', 'film');
  const votes = film.ratingKinopoiskVoteCount;
  if (!Number.isInteger(votes) || votes < 0 || votes > 2147483647) {
    throw new ImportStop('Отсутствует или некорректно значение ratingKinopoiskVoteCount', 'film');
  }
  return votes;
}

async function enrichMovie(db, api, id, log) {
  await db.query('BEGIN');
  try {
    // Recheck after selecting the batch and avoid duplicate requests during concurrent runs.
    const { rows: [movie] } = await db.query(`
      SELECT kinopoisk_id, title_ru FROM movies
      WHERE id = $1 AND kinopoisk_vote_count IS NULL
      FOR UPDATE SKIP LOCKED
    `, [id]);
    let result;
    if (movie) {
      log(`Фильм «${movie.title_ru}» (ID ${movie.kinopoisk_id})`);
      try {
        result = { votes: await fetchVotes(api, movie.kinopoisk_id) };
      } catch (error) {
        if (!(error instanceof ImportStop) || error.kind !== 'film') throw error;
        result = { error: error.message };
      }
      if (result.error) {
        await db.query(`
          INSERT INTO kinopoisk_vote_failures (movie_id, attempted_at) VALUES ($1, statement_timestamp())
          ON CONFLICT (movie_id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
        `, [id]);
      } else {
        await db.query('UPDATE movies SET kinopoisk_vote_count = $2 WHERE id = $1', [id, result.votes]);
        await db.query('DELETE FROM kinopoisk_vote_failures WHERE movie_id = $1', [id]);
      }
    }
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

export async function enrichKinopoiskVotes({ db, api, budget, log = console.log }) {
  const initial = await voteStats(db);
  let successful = 0, failed = 0, stopped;
  const counters = () => `Запросов ${api.requests}/${budget} | Успешно ${successful} | Ошибок ${failed}`;
  log(progress(initial.total, initial.filled));
  const { rows } = await db.query(`
    SELECT m.id FROM movies m LEFT JOIN kinopoisk_vote_failures f ON f.movie_id = m.id
    WHERE m.kinopoisk_vote_count IS NULL
    ORDER BY f.attempted_at NULLS FIRST, m.id
    LIMIT $1
  `, [budget]);
  for (const { id } of rows) {
    const before = api.requests;
    try {
      const result = await enrichMovie(db, api, id, log);
      if (!result) continue;
      if (result.error) {
        failed++;
        log(result.error);
      } else {
        successful++;
        log(`Голосов ${number.format(result.votes)}`);
      }
    } catch (error) {
      if (api.requests > before) failed++;
      if (!(error instanceof ImportStop)) {
        log(counters());
        throw error;
      }
      stopped = error;
      log(error.message);
    }
    log(`${counters()} | ${progress(initial.total, initial.filled + successful)}`);
    if (stopped) break;
  }

  const final = await voteStats(db);
  log(`Итог | ${counters()} | ${progress(final.total, final.filled)}`);
  log(`Менее 10 000 — ${final.under_10000}
10 000–49 999 — ${final.from_10000}
50 000–99 999 — ${final.from_50000}
100 000–249 999 — ${final.from_100000}
250 000–499 999 — ${final.from_250000}
500 000–999 999 — ${final.from_500000}
От 1 000 000 — ${final.from_1000000}
Необработано — ${final.total - final.filled}`);
  return { ...final, requests: api.requests, successful, failed, stopped };
}
