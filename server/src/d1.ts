// The D1 database (schema.sql): translations made, for everyone to read, and the stats.
// Only the backlog writes here, once per new song: a song already translated is read, never
// written, however often it is played.
import type { Sink } from './backlog';

/** A song's translation, or null when it has none yet. */
export async function readTranslation(db: D1Database, key: string): Promise<(string | null)[] | null> {
  const row = await db.prepare('SELECT body FROM translations WHERE key = ?').bind(key).first<{ body: string }>();
  if (!row) return null;
  try {
    const v = JSON.parse(row.body) as unknown;
    return Array.isArray(v) ? (v as (string | null)[]) : null;
  } catch {
    return null;
  }
}

export function d1Sink(db: D1Database): Sink {
  return {
    async done(job, translations, model, now) {
      await db.prepare('INSERT OR REPLACE INTO translations (key, target, body, model, created) VALUES (?, ?, ?, ?, ?)')
        .bind(job.key, job.target, JSON.stringify(translations), model, now).run();
    },
    async event(day, name) {
      await db.prepare('INSERT INTO events (day, event, count) VALUES (?, ?, 1) ON CONFLICT(day, event) DO UPDATE SET count = count + 1')
        .bind(day, name).run();
    },
    async usage(day, input, output, songs) {
      await db.prepare(
        'INSERT INTO usage (day, songs, input, output) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT(day) DO UPDATE SET songs = songs + excluded.songs, input = input + excluded.input, output = output + excluded.output',
      ).bind(day, songs, input, output).run();
    },
  };
}

/** The daily clean-up: stats and usage older than 90 days. */
export async function cleanUp(db: D1Database, ninetyDaysAgo: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM usage WHERE day < ?').bind(ninetyDaysAgo),
    db.prepare('DELETE FROM events WHERE day < ?').bind(ninetyDaysAgo),
  ]);
}
