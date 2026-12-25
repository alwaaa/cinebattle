BEGIN;

CREATE TABLE IF NOT EXISTS game_results (
  id text PRIMARY KEY,
  nickname text NOT NULL,
  anonymous boolean NOT NULL,
  score bigint NOT NULL,
  health integer NOT NULL,
  mode text NOT NULL DEFAULT 'classic',
  completed_rounds bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE game_results
  ALTER COLUMN score TYPE bigint,
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'classic',
  ADD COLUMN IF NOT EXISTS completed_rounds bigint;

CREATE INDEX IF NOT EXISTS game_results_mode_ranking_idx
  ON game_results (mode, score DESC, health DESC, created_at ASC, id ASC);

DROP INDEX IF EXISTS game_results_ranking_idx;

COMMIT;
