import pg from 'pg';
import { rankResults } from '../src/rank-results.js';
import { LEADERBOARD_LIMIT, PAGE_SIZE } from '../src/leaderboard-pages.js';

export function createPostgresPool(connectionString) {
  return new pg.Pool({
    connectionString, connectionTimeoutMillis: 10000, statement_timeout: 12000, query_timeout: 15000
  });
}

export function logDatabaseError(context, error) {
  const code = error?.code;
  const safeCode = typeof code === 'string' && /^(?:[0-9A-Z]{5}|E[A-Z]{2,19})$/.test(code);
  console.error(context, safeCode ? code : 'UNKNOWN');
}

export function createPostgresStore(connectionString, pool = createPostgresPool(connectionString)) {
  // pg removes the failed idle client. The next request can acquire a new one.
  pool.on('error', error => logDatabaseError('PostgreSQL idle connection failed:', error));
  let initialization;
  function initialize() {
    initialization ??= pool.query(`
      CREATE TABLE IF NOT EXISTS game_results (
        id text PRIMARY KEY,
        nickname text NOT NULL,
        anonymous boolean NOT NULL,
        score integer NOT NULL,
        health integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `).then(() => pool.query(`
      CREATE INDEX IF NOT EXISTS game_results_ranking_idx
      ON game_results (score DESC, health DESC, created_at ASC, id ASC)
    `)).catch(error => {
      initialization = undefined;
      throw error;
    });
    return initialization;
  }
  return {
    async listPage(page) {
      await initialize();
      const { rows } = await pool.query(`
        WITH top AS (
          SELECT id, nickname, score, health, created_at FROM game_results
          ORDER BY score DESC, health DESC, created_at ASC, id ASC LIMIT $1
        ), bounds AS (
          SELECT count(*)::int AS total FROM top
        ), selected AS (
          SELECT * FROM top ORDER BY score DESC, health DESC, created_at ASC, id ASC
          LIMIT $2::int OFFSET (SELECT (least($3::int, greatest(1, ceil(total::numeric / $2::int)::int)) - 1) * $2::int FROM bounds)
        )
        SELECT total, coalesce((SELECT json_agg(json_build_object(
          'nickname', nickname, 'score', score, 'health', health
        ) ORDER BY score DESC, health DESC, created_at ASC, id ASC) FROM selected), '[]'::json) AS entries
        FROM bounds
      `, [LEADERBOARD_LIMIT, PAGE_SIZE, page]);
      const { total, entries } = rows[0];
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      return { entries, page: Math.min(page, pages), pages };
    },
    async list() {
      await initialize();
      const { rows } = await pool.query(
        'SELECT id, nickname, anonymous, score, health, created_at FROM game_results ORDER BY score DESC, health DESC, created_at ASC, id ASC LIMIT $1',
        [LEADERBOARD_LIMIT]
      );
      return rankResults(rows.map(({ created_at, ...row }) => ({
        ...row, createdAt: created_at.toISOString()
      })));
    },
    async add(result) {
      await initialize();
      await pool.query(
        'INSERT INTO game_results (id, nickname, anonymous, score, health) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING',
        [result.id, result.nickname, result.anonymous, result.score, result.health]
      );
    },
    close() { return pool.end(); }
  };
}
