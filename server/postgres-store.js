import pg from 'pg';
import { rankResults } from '../src/rank-results.js';

export function createPostgresStore(connectionString) {
  const pool = new pg.Pool({ connectionString });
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
    `).catch(error => {
      initialization = undefined;
      throw error;
    });
    return initialization;
  }
  return {
    async list() {
      await initialize();
      const { rows } = await pool.query(
        'SELECT id, nickname, anonymous, score, health, created_at FROM game_results'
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
