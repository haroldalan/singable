// The server's SQL against a real SQLite engine (test/sqlite.ts): the backlog's storage in the
// Durable Object (src/sqlstore.ts) and the D1 database (src/d1.ts, schema.sql).
// Lines here are made up, never a song's lyrics.
import { describe, expect, it } from 'vitest';
import schema from '../schema.sql?raw';
import { Backlog, type Job, type Sink } from '../src/backlog';
import type { Config, Translate } from '../src/core';
import { cleanUp, d1Sink, readTranslation } from '../src/d1';
import { sqlStore } from '../src/sqlstore';
import { DatabaseSync, d1Database, durableSql, rowsOf } from './sqlite';

const DAY = '2026-11-11';
const NOW = Date.UTC(2026, 10, 11, 12);
const job = (key: string, listeners: number, firstSeen: number, more: Partial<Job> = {}): Job =>
  ({ key, target: 'en', language: 'ta', lines: [`${key} vari onru`, `${key} vari irandu`], listeners, firstSeen, lastSeen: firstSeen, tries: 0, ...more });

function store() {
  const db = new DatabaseSync(':memory:');
  return { db, jobs: sqlStore(durableSql(db)) };
}

describe('the backlog\'s storage (Durable Object SQLite)', () => {
  it('keeps a song as it was put, replaces it, and removes it', () => {
    const { jobs } = store();
    expect(jobs.get('one')).toBeNull();
    const one = job('one', 2, 100, { language: null, tries: 1, lastSeen: 300 });
    jobs.put(one);
    expect(jobs.get('one')).toEqual(one);
    jobs.put({ ...one, listeners: 3, lines: ['pudhu vari'] });
    expect(jobs.get('one')).toMatchObject({ listeners: 3, lines: ['pudhu vari'] });
    expect(jobs.size()).toBe(1);
    jobs.remove('one');
    expect(jobs.get('one')).toBeNull();
  });

  it('gives the waiting songs in turn: most listeners first, then the oldest, without those being translated', () => {
    const { jobs } = store();
    jobs.put(job('quiet-old', 1, 100));
    jobs.put(job('loud-new', 3, 400));
    jobs.put(job('loud-old', 3, 200));
    jobs.put(job('quiet-new', 1, 300));
    const keys = (limit: number, except: string[] = []) => jobs.next(limit, new Set(except)).map((j) => j.key);
    expect(keys(10)).toEqual(['loud-old', 'loud-new', 'quiet-old', 'quiet-new']);
    expect(keys(2)).toEqual(['loud-old', 'loud-new']);
    expect(keys(2, ['loud-old', 'quiet-old'])).toEqual(['loud-new', 'quiet-new']);
    expect(keys(1, ['loud-old', 'loud-new', 'quiet-old', 'quiet-new'])).toEqual([]);
  });

  it('counts the songs waiting, and those ahead of one, without those being translated', () => {
    const { jobs } = store();
    jobs.put(job('quiet-old', 1, 100));
    jobs.put(job('loud-new', 3, 400));
    jobs.put(job('loud-old', 3, 200));
    expect(jobs.size()).toBe(3);
    expect(jobs.size(new Set(['loud-old']))).toBe(2);
    expect(jobs.size(new Set(['loud-old', 'loud-new', 'quiet-old']))).toBe(0);
    expect(jobs.ahead(jobs.get('loud-old')!, new Set())).toBe(0);
    expect(jobs.ahead(jobs.get('loud-new')!, new Set())).toBe(1);
    expect(jobs.ahead(jobs.get('quiet-old')!, new Set())).toBe(2);
    expect(jobs.ahead(jobs.get('quiet-old')!, new Set(['loud-old']))).toBe(1);
    // A song not stored yet (a new one, before it is put) is placed the same way.
    expect(jobs.ahead(job('newcomer', 0, 500), new Set())).toBe(3);
    expect(jobs.ahead(job('newcomer', 0, 500), new Set(['loud-old', 'loud-new']))).toBe(1);
  });

  it('counts each listener once a day per song, and what their new songs charged them', () => {
    const { jobs } = store();
    expect(jobs.seenToday(DAY, 'a')).toBe(0);
    expect(jobs.charsToday(DAY, 'a')).toBe(0);
    expect(jobs.markSeen(DAY, 'a', 'one', 1200)).toBe(true);
    expect(jobs.markSeen(DAY, 'a', 'one')).toBe(false);
    expect(jobs.markSeen(DAY, 'a', 'two', 300)).toBe(true);
    expect(jobs.markSeen(DAY, 'a', 'three')).toBe(true); // a song already waiting: counted, not charged
    expect(jobs.markSeen(DAY, 'b', 'one')).toBe(true);
    expect(jobs.markSeen('2026-11-12', 'a', 'one', 50)).toBe(true);
    expect(jobs.seenToday(DAY, 'a')).toBe(3);
    expect(jobs.charsToday(DAY, 'a')).toBe(1500);
    expect(jobs.seenToday(DAY, 'b')).toBe(1);
    expect(jobs.charsToday(DAY, 'b')).toBe(0);
    expect(jobs.charsToday('2026-11-12', 'a')).toBe(50);
  });

  it('charges a song added again the same day (after it was dropped), counting it once', () => {
    const { jobs } = store();
    expect(jobs.markSeen(DAY, 'a', 'one', 1000)).toBe(true);
    expect(jobs.markSeen(DAY, 'a', 'one', 1000)).toBe(false);
    expect(jobs.seenToday(DAY, 'a')).toBe(1);
    expect(jobs.charsToday(DAY, 'a')).toBe(2000);
  });

  it('adds up each day\'s usage', () => {
    const { jobs } = store();
    expect(jobs.usage(DAY)).toEqual({ songs: 0, input: 0, output: 0 });
    jobs.addUsage(DAY, 100, 30, 1);
    jobs.addUsage(DAY, 50, 20, 0);
    jobs.addUsage('2026-11-12', 7, 3, 1);
    expect(jobs.usage(DAY)).toEqual({ songs: 1, input: 150, output: 50 });
    expect(jobs.usage('2026-11-12')).toEqual({ songs: 1, input: 7, output: 3 });
  });

  it('forgets earlier days\' listeners, usage past 90 days, and songs nobody asked for since', () => {
    const { db, jobs } = store();
    jobs.markSeen('2026-11-10', 'a', 'one', 500);
    jobs.markSeen(DAY, 'a', 'one', 500);
    jobs.addUsage('2026-08-12', 1, 1, 1); // 91 days before
    jobs.addUsage('2026-08-13', 2, 2, 1); // 90 days before
    jobs.addUsage(DAY, 3, 3, 1);
    jobs.put(job('old', 5, 100, { lastSeen: 999 }));
    jobs.put(job('older', 1, 50, { lastSeen: 10 }));
    jobs.put(job('kept', 1, 100, { lastSeen: 1000 }));
    jobs.giveUp('hopeless', 999);
    jobs.giveUp('lately', 1000);
    jobs.giveUp('lately', 1001); // given up on again: the later time stands
    expect(jobs.gaveUpAt('lately')).toBe(1001);
    expect(jobs.gaveUpAt('never')).toBeNull();
    expect(jobs.forget(DAY, 1000)).toBe(2);
    expect(jobs.gaveUpAt('hopeless')).toBeNull();
    expect(jobs.gaveUpAt('lately')).toBe(1001);
    expect(jobs.next(10, new Set()).map((j) => j.key)).toEqual(['kept']);
    expect(jobs.seenToday('2026-11-10', 'a')).toBe(0);
    expect(jobs.seenToday(DAY, 'a')).toBe(1);
    expect(rowsOf<{ day: string }>(db, 'SELECT day FROM usage ORDER BY day').map((r) => r.day)).toEqual(['2026-08-13', DAY]);
  });

  it('brings a database from before the size limit up to date, keeping what it holds', () => {
    // The Durable Object's tables as first deployed (2026-11-11): `seen` without `chars`.
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (key TEXT PRIMARY KEY, target TEXT NOT NULL, language TEXT, lines TEXT NOT NULL, listeners INTEGER NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS jobs_turn ON jobs (listeners DESC, first_seen ASC);
      CREATE TABLE IF NOT EXISTS seen (day TEXT NOT NULL, who TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (day, who, key));
      CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, songs INTEGER NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL);
      INSERT INTO seen (day, who, key) VALUES ('${DAY}', 'a', 'one');
      INSERT INTO jobs VALUES ('one', 'en', 'ta', '["oru vari"]', 1, 100, 100, 0);
      INSERT INTO usage VALUES ('${DAY}', 4, 400, 120);
    `);
    const columns = () => rowsOf<{ name: string }>(db, 'PRAGMA table_info(seen)').map((c) => c.name);
    expect(columns()).toEqual(['day', 'who', 'key']);

    const jobs = sqlStore(durableSql(db));
    expect(columns()).toEqual(['day', 'who', 'key', 'chars']);
    expect(jobs.get('one')).toMatchObject({ lines: ['oru vari'], listeners: 1 });
    expect(jobs.usage(DAY)).toEqual({ songs: 4, input: 400, output: 120 });
    expect(jobs.seenToday(DAY, 'a')).toBe(1);
    expect(jobs.charsToday(DAY, 'a')).toBe(0); // rows from before charge nothing
    expect(jobs.markSeen(DAY, 'a', 'one')).toBe(false);
    expect(jobs.markSeen(DAY, 'a', 'two', 700)).toBe(true);
    expect(jobs.charsToday(DAY, 'a')).toBe(700);

    // Every start of the Durable Object runs it again: nothing more to do, nothing lost.
    const again = sqlStore(durableSql(db));
    expect(columns()).toEqual(['day', 'who', 'key', 'chars']);
    expect(again.charsToday(DAY, 'a')).toBe(700);
  });

  it('runs the backlog: limits by size, and works through the songs most-listened first', async () => {
    const order: string[] = [];
    const ai: Translate = async ({ lines }) => {
      order.push(lines[0]!.split(' ')[0]!);
      return { translations: lines.map((l) => `EN(${l})`), input: 10, output: 20 };
    };
    const done = new Map<string, (string | null)[]>();
    const sink: Sink = { done: async (j, tr) => { done.set(j.key, tr); }, event: async () => {}, usage: async () => {} };
    const { jobs } = store();
    const config: Config = { targets: ['en'], dailyOutputTokens: 1000, dailySongsPerVisitor: 5, dailyCharsPerVisitor: 70, concurrency: 0, model: 'm' };
    const song = (name: string, who: string) => ({ key: name, target: 'en', language: 'ta', lines: [`${name} vari onru`, `${name} vari irandu`], who });
    const queue = new Backlog(jobs, sink, ai, config, () => {}, () => NOW); // concurrency 0: nothing is translated on request
    expect(await queue.submit(song('quiet', 'a'))).toEqual({ status: 202, position: 1 }); // 32 characters
    expect(await queue.submit(song('loud', 'a'))).toEqual({ status: 202, position: 1 }); // 30 more; as old as the first
    expect(await queue.submit(song('third', 'a'))).toMatchObject({ status: 429 }); // 32 more: past 70
    expect(await queue.submit(song('loud', 'b'))).toEqual({ status: 202, position: 1 });
    expect(jobs.charsToday(DAY, 'a')).toBe(62);
    expect(jobs.charsToday(DAY, 'b')).toBe(0);

    await new Backlog(jobs, sink, ai, { ...config, concurrency: 1 }, () => {}, () => NOW).drain();
    expect(order).toEqual(['loud', 'quiet']);
    expect(done.get('loud')).toEqual(['EN(loud vari onru)', 'EN(loud vari irandu)']);
    expect(jobs.size()).toBe(0);
    expect(jobs.usage(DAY)).toEqual({ songs: 2, input: 20, output: 40 });
  });
});

describe('the database (D1, schema.sql)', () => {
  function database() {
    const raw = new DatabaseSync(':memory:');
    raw.exec(schema);
    return { raw, db: d1Database(raw) };
  }
  const one = job('one', 1, 100);

  it('reads a song\'s translation, or nothing when it has none or it can\'t be read', async () => {
    const { raw, db } = database();
    expect(await readTranslation(db, 'one')).toBeNull();
    await d1Sink(db).done(one, ['I am a line', null], 'model-a', NOW);
    expect(await readTranslation(db, 'one')).toEqual(['I am a line', null]);
    raw.prepare('INSERT INTO translations VALUES (?, ?, ?, ?, ?)').run('broken', 'en', '{not json', 'm', 1);
    raw.prepare('INSERT INTO translations VALUES (?, ?, ?, ?, ?)').run('odd', 'en', '{"a": 1}', 'm', 1);
    expect(await readTranslation(db, 'broken')).toBeNull();
    expect(await readTranslation(db, 'odd')).toBeNull();
  });

  it('keeps one translation per song: a later one replaces it', async () => {
    const { raw, db } = database();
    const sink = d1Sink(db);
    await sink.done(one, ['first'], 'model-a', NOW);
    await sink.done(one, ['second'], 'model-b', NOW + 5);
    expect(rowsOf(raw, 'SELECT * FROM translations')).toEqual([{ key: 'one', target: 'en', body: '["second"]', model: 'model-b', created: NOW + 5 }]);
  });

  it('counts each day\'s events and usage', async () => {
    const { raw, db } = database();
    const sink = d1Sink(db);
    await sink.event(DAY, 'queued');
    await sink.event(DAY, 'queued');
    await sink.event(DAY, 'translated');
    await sink.event('2026-11-12', 'queued');
    expect(rowsOf(raw, 'SELECT day, event, count FROM events ORDER BY day, event')).toEqual([
      { day: DAY, event: 'queued', count: 2 },
      { day: DAY, event: 'translated', count: 1 },
      { day: '2026-11-12', event: 'queued', count: 1 },
    ]);
    await sink.usage(DAY, 100, 30, 1);
    await sink.usage(DAY, 50, 20, 0);
    expect(rowsOf(raw, 'SELECT * FROM usage')).toEqual([{ day: DAY, songs: 1, input: 150, output: 50 }]);
  });

  it('drops stats and usage from before the day given, and nothing else', async () => {
    const { raw, db } = database();
    const sink = d1Sink(db);
    await sink.done(one, ['kept'], 'm', 1);
    for (const day of ['2026-08-12', '2026-08-13', DAY]) {
      await sink.event(day, 'queued');
      await sink.usage(day, 1, 1, 1);
    }
    await cleanUp(db, '2026-08-13');
    expect(rowsOf<{ day: string }>(raw, 'SELECT day FROM events ORDER BY day').map((r) => r.day)).toEqual(['2026-08-13', DAY]);
    expect(rowsOf<{ day: string }>(raw, 'SELECT day FROM usage ORDER BY day').map((r) => r.day)).toEqual(['2026-08-13', DAY]);
    expect(await readTranslation(db, 'one')).toEqual(['kept']);
  });
});
