ALTER TABLE movies
  ADD COLUMN IF NOT EXISTS kinopoisk_vote_count INTEGER DEFAULT NULL
  CHECK (kinopoisk_vote_count >= 0);

CREATE TABLE IF NOT EXISTS kinopoisk_api_requests (
  requested_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS kinopoisk_api_requests_time_idx ON kinopoisk_api_requests (requested_at);

CREATE TABLE IF NOT EXISTS kinopoisk_vote_failures (
  movie_id bigint PRIMARY KEY REFERENCES movies(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL
);
