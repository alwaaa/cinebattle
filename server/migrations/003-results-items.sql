BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE game_results ADD COLUMN IF NOT EXISTS items jsonb;

COMMIT;
