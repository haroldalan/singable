// The backlog's storage in the Durable Object's own SQLite (synchronous, as Durable Objects are).
import type { Job, JobStore, Usage } from './backlog';
import type { RestWhy } from './core';
import type { RestStore } from './providers';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  key TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  language TEXT,
  lines TEXT NOT NULL,           -- JSON; deleted with the row once translated
  listeners INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS jobs_turn ON jobs (listeners DESC, first_seen ASC);
-- Who asked for what today (a salted daily fingerprint, never an address); kept one day.
-- chars: what a new song charged the listener who added it (0 for a song already waiting).
CREATE TABLE IF NOT EXISTS seen (day TEXT NOT NULL, who TEXT NOT NULL, key TEXT NOT NULL, chars INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, who, key));
-- Songs the AI couldn't translate, by key alone (no lyrics): refused for a week (backlog.ts).
CREATE TABLE IF NOT EXISTS given_up (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, songs INTEGER NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL);
-- AIs left alone until a time (providers.ts): a day's allowance spent, a key refused. By name
-- ('workers-ai', 'gemini-3'), never a key.
CREATE TABLE IF NOT EXISTS rests (name TEXT PRIMARY KEY, until INTEGER NOT NULL, why TEXT NOT NULL);
-- Small state that must survive a restart: the AI's health (backlog.ts), when each alert was
-- last sent (alerts.ts).
CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
-- The day's counts for the daily summary (alerts.ts): songs queued, translated per model, given
-- up... No song, no listener. Kept 30 days.
CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, name));
`;

type Row = { key: string; target: string; language: string | null; lines: string; listeners: number; first_seen: number; last_seen: number; tries: number };

const toJob = (r: Row): Job => ({
  key: r.key, target: r.target, language: r.language, lines: JSON.parse(r.lines) as string[],
  listeners: r.listeners, firstSeen: r.first_seen, lastSeen: r.last_seen, tries: r.tries,
});

/** `key NOT IN (...)` for the songs being translated, with its bindings. */
const notIn = (except: Set<string>) => (except.size ? { sql: ` AND key NOT IN (${[...except].map(() => '?').join(', ')})`, args: [...except] } : { sql: '', args: [] });

/**
 * Brings a database made by an earlier version up to SCHEMA (CREATE TABLE IF NOT EXISTS leaves
 * an existing table as it was): `seen` had no `chars` before the daily size limit. Its old rows
 * charge nothing.
 */
function migrate(sql: SqlStorage): void {
  const columns = sql.exec<{ name: string }>('PRAGMA table_info(seen)').toArray().map((c) => c.name);
  if (!columns.includes('chars')) sql.exec('ALTER TABLE seen ADD COLUMN chars INTEGER NOT NULL DEFAULT 0');
}

export function sqlStore(sql: SqlStorage): JobStore {
  sql.exec(SCHEMA);
  migrate(sql);
  return {
    get(key) {
      const rows = sql.exec<Row>('SELECT * FROM jobs WHERE key = ?', key).toArray();
      return rows[0] ? toJob(rows[0]) : null;
    },
    put(j) {
      sql.exec(
        'INSERT OR REPLACE INTO jobs (key, target, language, lines, listeners, first_seen, last_seen, tries) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        j.key, j.target, j.language, JSON.stringify(j.lines), j.listeners, j.firstSeen, j.lastSeen, j.tries,
      );
    },
    remove(key) {
      sql.exec('DELETE FROM jobs WHERE key = ?', key);
    },
    next(limit, except) {
      const n = notIn(except);
      return sql.exec<Row>(`SELECT * FROM jobs WHERE 1 = 1${n.sql} ORDER BY listeners DESC, first_seen ASC LIMIT ?`, ...n.args, limit).toArray().map(toJob);
    },
    size(except = new Set()) {
      const n = notIn(except);
      return sql.exec<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE 1 = 1${n.sql}`, ...n.args).one().n;
    },
    ahead(job, except) {
      const n = notIn(except);
      return sql.exec<{ n: number }>(
        `SELECT count(*) AS n FROM jobs WHERE (listeners > ? OR (listeners = ? AND first_seen < ?))${n.sql}`,
        job.listeners, job.listeners, job.firstSeen, ...n.args,
      ).one().n;
    },
    markSeen(day, who, key, chars = 0) {
      const first = sql.exec('INSERT OR IGNORE INTO seen (day, who, key, chars) VALUES (?, ?, ?, ?)', day, who, key, chars).rowsWritten > 0;
      // Added again the same day (it was dropped after failing): charged again, counted once.
      if (!first && chars > 0) sql.exec('UPDATE seen SET chars = chars + ? WHERE day = ? AND who = ? AND key = ?', chars, day, who, key);
      return first;
    },
    seenToday(day, who) {
      return sql.exec<{ n: number }>('SELECT count(*) AS n FROM seen WHERE day = ? AND who = ?', day, who).one().n;
    },
    charsToday(day, who) {
      return sql.exec<{ n: number }>('SELECT coalesce(sum(chars), 0) AS n FROM seen WHERE day = ? AND who = ?', day, who).one().n;
    },
    usage(day): Usage {
      return sql.exec<{ songs: number; input: number; output: number }>('SELECT songs, input, output FROM usage WHERE day = ?', day).toArray()[0] ?? { songs: 0, input: 0, output: 0 };
    },
    addUsage(day, input, output, songs) {
      sql.exec(
        'INSERT INTO usage (day, songs, input, output) VALUES (?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET songs = songs + excluded.songs, input = input + excluded.input, output = output + excluded.output',
        day, songs, input, output,
      );
    },
    meta(name) {
      return sql.exec<{ value: string }>('SELECT value FROM meta WHERE name = ?', name).toArray()[0]?.value ?? null;
    },
    setMeta(name, value) {
      sql.exec('INSERT OR REPLACE INTO meta (name, value) VALUES (?, ?)', name, value);
    },
    bump(day, name, by = 1) {
      sql.exec('INSERT INTO counts (day, name, n) VALUES (?, ?, ?) ON CONFLICT(day, name) DO UPDATE SET n = n + excluded.n', day, name, by);
    },
    counts(day) {
      return Object.fromEntries(sql.exec<{ name: string; n: number }>('SELECT name, n FROM counts WHERE day = ?', day).toArray().map((r) => [r.name, r.n]));
    },
    giveUp(key, now) {
      sql.exec('INSERT OR REPLACE INTO given_up (key, at) VALUES (?, ?)', key, now);
    },
    gaveUpAt(key) {
      return sql.exec<{ at: number }>('SELECT at FROM given_up WHERE key = ?', key).toArray()[0]?.at ?? null;
    },
    forget(day, before) {
      sql.exec('DELETE FROM seen WHERE day < ?', day);
      sql.exec('DELETE FROM given_up WHERE at < ?', before);
      sql.exec('DELETE FROM rests WHERE until < ?', Date.parse(day));
      sql.exec('DELETE FROM counts WHERE day < ?', new Date(Date.parse(day) - 30 * 86_400_000).toISOString().slice(0, 10));
      sql.exec('DELETE FROM usage WHERE day < ?', new Date(Date.parse(day) - 90 * 86_400_000).toISOString().slice(0, 10));
      return sql.exec('DELETE FROM jobs WHERE last_seen < ?', before).rowsWritten;
    },
  };
}

/** The AIs' rests (providers.ts), in the same database as the backlog (sqlStore makes the table). */
export function restStore(sql: SqlStorage): RestStore {
  return {
    restingUntil(name) {
      return sql.exec<{ until: number }>('SELECT until FROM rests WHERE name = ?', name).toArray()[0]?.until ?? null;
    },
    rest(name, until, why: RestWhy) {
      sql.exec('INSERT OR REPLACE INTO rests (name, until, why) VALUES (?, ?, ?)', name, until, why);
    },
    resting(now) {
      return sql.exec<{ name: string; until: number; why: RestWhy }>('SELECT name, until, why FROM rests WHERE until > ? ORDER BY name', now).toArray();
    },
  };
}
