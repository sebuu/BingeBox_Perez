-- The complete shape of the database. Safe to run against an empty database,
-- and safe to run twice.
--
-- The ALTER lines at the bottom bring a database created from an earlier
-- version of this schema up to date. They are also safe to run twice.

CREATE TABLE IF NOT EXISTS media (
  id         SERIAL PRIMARY KEY,
  title      TEXT        NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  type       TEXT        NOT NULL CHECK (type IN ('movie', 'tv')),
  year       INTEGER     CHECK (year IS NULL OR year BETWEEN 1888 AND 2100),
  synopsis   TEXT        NOT NULL DEFAULT '',
  poster_url TEXT        NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Anyone can add a title, so the same film can be added twice. This stops it.
-- Case is ignored, so "dune" and "Dune" count as the same title.
CREATE UNIQUE INDEX IF NOT EXISTS media_title_type_idx ON media (lower(title), type);
CREATE INDEX IF NOT EXISTS media_type_idx ON media (type);

-- A title can be reviewed many times, by many people. ON DELETE CASCADE means
-- removing a title also removes its reviews.
CREATE TABLE IF NOT EXISTS reviews (
  id            SERIAL PRIMARY KEY,
  media_id      INTEGER     NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  reviewer_name TEXT        NOT NULL DEFAULT 'Anonymous'
                            CHECK (length(reviewer_name) BETWEEN 1 AND 40),
  rating        INTEGER     NOT NULL CHECK (rating BETWEEN 1 AND 5),
  thoughts      TEXT        NOT NULL DEFAULT '',
  watched_at    DATE        NOT NULL DEFAULT CURRENT_DATE
);

CREATE INDEX IF NOT EXISTS reviews_media_id_idx ON reviews (media_id);
CREATE INDEX IF NOT EXISTS reviews_watched_at_idx ON reviews (watched_at DESC);

-- ---- upgrades from the first version of this schema ----
ALTER TABLE media ADD COLUMN IF NOT EXISTS year INTEGER;
ALTER TABLE media ADD COLUMN IF NOT EXISTS synopsis TEXT NOT NULL DEFAULT '';
ALTER TABLE media DROP COLUMN IF EXISTS status;
DROP INDEX IF EXISTS media_status_idx;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reviewer_name TEXT NOT NULL DEFAULT 'Anonymous';