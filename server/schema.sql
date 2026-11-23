-- The translation server's database (Cloudflare D1): translations made, and stats. Lyrics are
-- never stored here: a song is found by a hash of its lines (core.ts cacheKey). Songs waiting
-- to be translated, with their lyrics, live in the backlog's Durable Object (sqlstore.ts).

CREATE TABLE IF NOT EXISTS translations (
  key TEXT PRIMARY KEY,      -- cacheKey(target, lines)
  target TEXT NOT NULL,      -- e.g. 'en'
  body TEXT NOT NULL,        -- JSON: one translation (or null) per line
  model TEXT NOT NULL,       -- the model that translated it
  created INTEGER NOT NULL   -- ms since the epoch
);

-- What the AI was asked for each UTC day, against DAILY_OUTPUT_TOKENS.
CREATE TABLE IF NOT EXISTS usage (
  day TEXT PRIMARY KEY,      -- YYYY-MM-DD
  songs INTEGER NOT NULL DEFAULT 0,
  input INTEGER NOT NULL DEFAULT 0,
  output INTEGER NOT NULL DEFAULT 0
);

-- What the backlog did each UTC day, for `npm run stats`: queued, song-<language>-<target> (new
-- songs per pair of languages), translated, ai-busy,
-- ai-failed, ai-bad-answer, dropped. (Songs served from the cache aren't counted: nothing is
-- written for them. Cloudflare's dashboard shows request totals.)
CREATE TABLE IF NOT EXISTS events (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event)
);
