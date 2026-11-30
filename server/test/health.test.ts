// An AI outage: songs kept, the owner told, the worker waiting longer, recovery noticed; and the
// alerts and daily summary. Lines here are made up, never a song's lyrics.
import { describe, expect, it, vi } from 'vitest';
import { alerter, dailySummary, keyRefusedText, REPEAT_MS } from '../src/alerts';
import { Backlog, BACKOFF_MS, DOWN_AFTER, HEALTHY_MS, MAX_TRIES, STALL_MS, duration } from '../src/backlog';
import { UpstreamError, type Config, type Translate } from '../src/core';
import { inOrder, memoryRests } from '../src/providers';
import { restStore, sqlStore } from '../src/sqlstore';
import { memoryJobs } from './memory';
import { durableSql } from './sqlite';

const config: Config = { targets: ['en'], dailyOutputTokens: 100_000, dailySongsPerVisitor: 50, dailyCharsPerVisitor: 0, concurrency: 2 };
const NOW = Date.UTC(2026, 10, 30, 12);
const song = (name: string, who = 'a') => ({ key: name, target: 'en', language: 'ta', lines: [`${name} vari onru`, `${name} vari irandu`], who });

/** An AI that works until `broken` is set, then fails as `failure` says. */
function switchable(failure: () => Promise<never>) {
  const state = { broken: false };
  const translate = vi.fn<Translate>(async ({ lines }) => {
    if (state.broken) return failure();
    return { translations: lines.map((l) => `EN(${l})`), input: 10, output: 20, model: 'gemma' };
  });
  return { state, translate };
}

function setup(translate: Translate) {
  const store = memoryJobs();
  const events: string[] = [];
  const done = new Map<string, unknown>();
  const sink = {
    done: async (job: { key: string }, tr: unknown) => { done.set(job.key, tr); },
    event: async (_d: string, e: string) => { events.push(e); },
    usage: async () => {},
  };
  const wakes: number[] = [];
  const clock = { now: NOW };
  const notes: [string, string][] = [];
  const backlog = new Backlog(store, sink, translate, config, (at) => wakes.push(at), () => clock.now, [1, 1], 25_000, (k, t) => notes.push([k, t]));
  return { store, backlog, events, done, wakes, clock, notes };
}

const revoked = () => Promise.reject(new UpstreamError('gemini HTTP 401: API key revoked'));

describe('an AI outage', () => {
  it('keeps every song, counts no tries, and tells the owner once, when different songs keep failing', async () => {
    const ai = switchable(revoked);
    const { backlog, store, events, notes, clock } = setup(ai.translate);
    expect((await backlog.submit(song('first'))).status).toBe(200);
    ai.state.broken = true;
    // An hour on, nothing has been translated: the AI isn't known to work any more.
    clock.now = NOW + HEALTHY_MS;
    for (let i = 0; i < DOWN_AFTER + 2; i++) {
      // Each listener's song is tried at once (one at a time while paused) and fails.
      expect((await backlog.submit(song(`s${i}`, `w${i}`))).status).toBe(202);
      clock.now += 1000;
    }
    for (let i = 0; i < DOWN_AFTER + 2; i++) expect(store.get(`s${i}`)).toMatchObject({ tries: 0 });
    expect(events).not.toContain('dropped');
    expect(events).not.toContain('gave-up');
    expect(events.filter((e) => e === 'ai-down')).toHaveLength(1);
    expect(notes).toHaveLength(1);
    expect(notes[0]![0]).toBe('down');
    expect(notes[0]![1]).toMatch(/last 5 different songs all failed/);
    expect(notes[0]![1]).toMatch(/API key revoked/);
    expect(notes[0]![1]).toMatch(/5 waiting/);
    expect(backlog.status().ai).toMatchObject({ down: true, failingSongs: DOWN_AFTER });
    // Seven failures in seven seconds, all during the first wait: it is still the first wait.
    expect(backlog.health()).toMatchObject({ step: 1, pauseUntil: NOW + HEALTHY_MS + BACKOFF_MS[0]! });
  });

  it('doesn\'t drop a song that fails again and again when nothing else is translated', async () => {
    const ai = vi.fn<Translate>(revoked);
    const { backlog, store, events } = setup(ai);
    for (let i = 0; i < MAX_TRIES + 2; i++) await backlog.submit(song('lonely', `w${i}`));
    expect(store.get('lonely')).toMatchObject({ tries: 0 });
    expect(events).not.toContain('dropped');
  });

  it('waits longer after each failure, and the worker starts nothing before then', async () => {
    const ai = vi.fn<Translate>(revoked);
    const { backlog, wakes, clock } = setup(ai);
    await backlog.submit(song('one'));
    expect(backlog.health().pauseUntil).toBe(NOW + BACKOFF_MS[0]!);
    // An alarm set earlier fires before then: nothing is asked, it waits for the pause.
    wakes.length = 0;
    clock.now = NOW + 1000;
    await backlog.drain();
    expect(ai).toHaveBeenCalledTimes(1);
    expect(wakes).toEqual([NOW + BACKOFF_MS[0]!]);
    // Then it tries, fails, and waits longer.
    clock.now = NOW + BACKOFF_MS[0]!;
    await backlog.drain();
    expect(ai).toHaveBeenCalledTimes(2);
    expect(backlog.health().pauseUntil).toBe(clock.now + BACKOFF_MS[1]!);
    expect(wakes.at(-1)).toBe(clock.now + BACKOFF_MS[1]!);
  });

  it('notices the AI is back from a listener\'s song, tells the owner, and works through the queue', async () => {
    const ai = switchable(revoked);
    ai.state.broken = true;
    const { backlog, store, notes, wakes, clock, events } = setup(ai.translate);
    for (let i = 0; i < DOWN_AFTER; i++) {
      await backlog.submit(song(`s${i}`, `w${i}`));
      clock.now += 1000;
    }
    expect(backlog.health().down).not.toBeNull();
    ai.state.broken = false;
    // A listener's new song, while paused: tried at once, and translated.
    clock.now += 60_000;
    expect((await backlog.submit(song('fresh', 'z'))).status).toBe(200);
    expect(notes.map(([k]) => k)).toEqual(['down', 'back']);
    expect(notes[1]![1]).toMatch(/back \(gemma\), after \d+ min down\. 5 queued songs are being translated now/);
    expect(events).toContain('ai-back');
    expect(backlog.health()).toMatchObject({ down: null, failing: [], step: 0, pauseUntil: 0, lastOk: clock.now });
    // The worker is woken at once and translates the songs that waited.
    expect(wakes.at(-1)).toBe(clock.now);
    await backlog.drain();
    await backlog.drain();
    await backlog.drain();
    expect(store.jobs.size).toBe(0);
  });

  it('still blames the song while other songs are being translated', async () => {
    const ai = vi.fn<Translate>(async ({ lines }) => {
      if (lines[0]!.startsWith('bad')) throw new UpstreamError('400 invalid input');
      return { translations: lines.map((l) => `EN(${l})`), input: 1, output: 1, model: 'gemma' };
    });
    const { backlog, store, events, notes } = setup(ai);
    await backlog.submit(song('good'));
    for (let i = 0; i < MAX_TRIES; i++) await backlog.submit(song('bad', `w${i}`));
    expect(store.get('bad')).toBeNull();
    expect(events).toContain('dropped');
    expect(notes).toEqual([]);
  });

  it('sleeps until an AI\'s rest ends when every AI is resting, without asking', async () => {
    const rests = memoryRests();
    const clock = { now: NOW };
    rests.rest('workers-ai', NOW + 3_600_000, 'quota');
    rests.rest('gemini-1', NOW + 7_200_000, 'quota');
    const gemma = vi.fn<Translate>();
    const ai = inOrder([[{ name: 'workers-ai', translate: gemma }], [{ name: 'gemini-1', translate: gemma }]], rests, { clock: () => clock.now });
    const s = setup(ai);
    s.clock.now = NOW;
    expect((await s.backlog.submit(song('one'))).status).toBe(202);
    expect(gemma).not.toHaveBeenCalled();
    expect(s.backlog.health().pauseUntil).toBe(NOW + 3_600_000);
    // Not counted as a failure: the song keeps its tries, the AI isn't called down.
    expect(s.backlog.health()).toMatchObject({ down: null, failing: [] });
    expect(s.wakes.at(-1)).toBe(NOW + 3_600_000);
  });
});

describe('the provider order, when everything rests', () => {
  it('says when the first rest ends, but not when an AI is only busy', async () => {
    const rests = memoryRests();
    rests.rest('workers-ai', NOW + 3_600_000, 'quota');
    const resting = inOrder([[{ name: 'workers-ai', translate: vi.fn() }]], rests, { clock: () => NOW });
    await expect(resting({ language: null, target: 'en', lines: ['x'] })).rejects.toMatchObject({ busy: true, retryAt: NOW + 3_600_000 });
    const busy = inOrder([[{ name: 'workers-ai', translate: vi.fn() }], [{ name: 'gemini-1', translate: async () => { throw new UpstreamError('503', true); } }]], rests, { clock: () => NOW });
    await expect(busy({ language: null, target: 'en', lines: ['x'] })).rejects.toMatchObject({ busy: true, retryAt: undefined });
    // One AI failing outright while the others rest: a failure (the backlog decides whose), not busy.
    const broken = inOrder([[{ name: 'workers-ai', translate: async () => { throw new UpstreamError('5007: No such model'); } }], [{ name: 'gemini-1', translate: vi.fn() }]], (() => { const r = memoryRests(); r.rest('gemini-1', NOW + 3_600_000, 'key-refused'); return r; })(), { clock: () => NOW });
    await expect(broken({ language: null, target: 'en', lines: ['x'] })).rejects.toMatchObject({ busy: false, retryAt: undefined });
    // A rest ending within the minute: the usual short waits.
    const soon = memoryRests();
    soon.rest('workers-ai', NOW + 30_000, 'minute');
    const short = inOrder([[{ name: 'workers-ai', translate: vi.fn() }]], soon, { clock: () => NOW });
    await expect(short({ language: null, target: 'en', lines: ['x'] })).rejects.toMatchObject({ retryAt: undefined });
  });
});

describe('the alerts', () => {
  function discord(status = 204) {
    const posts: any[] = [];
    const f = (async (_url: string, init: RequestInit) => { posts.push(JSON.parse(init.body as string)); return new Response(null, { status }); }) as unknown as typeof fetch;
    return { f, posts };
  }

  it('posts to the webhook, pinging no one, each kind at most once every 6 hours', async () => {
    const { f, posts } = discord();
    const store = sqlStore(durableSql());
    const clock = { now: NOW };
    const pending: Promise<unknown>[] = [];
    const notify = alerter({ webhook: 'https://discord.example/hook', store, fetch: f, clock: () => clock.now, waitUntil: (p) => pending.push(p) });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    notify('down', 'AI translations have stopped @everyone');
    notify('down', 'again');
    notify('key-refused', 'gemini-3 was refused');
    clock.now += REPEAT_MS;
    notify('down', 'later');
    await Promise.all(pending);
    log.mockRestore();
    expect(posts.map((p) => p.content)).toEqual(['AI translations have stopped @everyone', 'gemini-3 was refused', 'later']);
    expect(posts[0]).toMatchObject({ username: 'Singable server', allowed_mentions: { parse: [] } });
  });

  it('only logs without a webhook, and never throws when Discord fails', async () => {
    const store = sqlStore(durableSql());
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => alerter({ store })('down', 'x')).not.toThrow();
    const failing = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    const pending: Promise<unknown>[] = [];
    alerter({ webhook: 'https://discord.example/hook', store, fetch: failing, waitUntil: (p) => pending.push(p) })('back', 'y');
    await Promise.all(pending);
    expect(err).toHaveBeenCalledWith('alert: offline');
    log.mockRestore();
    err.mockRestore();
  });

  it('says which Gemini key to replace', () => {
    expect(keyRefusedText('gemini-3', NOW)).toMatch(/key 3 in the list/);
  });

  it('sums up the day: songs per model, Gemma\'s neurons, what waits, what rests', () => {
    const text = dailySummary({
      day: '2026-11-30',
      counts: {
        queued: 320, translated: 300, 'gave-up': 4, dropped: 1,
        'translated:@cf/google/gemma-4-26b-a4b-it': 260, 'input:@cf/google/gemma-4-26b-a4b-it': 180_000, 'output:@cf/google/gemma-4-26b-a4b-it': 90_000,
        'translated:gemini-3.1-flash-lite': 40,
      },
      usage: { songs: 300, input: 220_000, output: 110_000 },
      waiting: 3,
      health: { lastOk: NOW, failing: [], down: null, step: 0, pauseUntil: 0, lastError: '' },
      resting: [{ name: 'gemini-3', until: NOW + 3_600_000, why: 'key-refused' }, { name: 'gemini-4', until: NOW + 30_000, why: 'minute' }],
      now: NOW,
    });
    expect(text).toMatch(/New songs 320, translated 300 \(Gemma 260, Gemini 40\), given up 4, dropped 1\./);
    expect(text).toMatch(/about 4,091 of its 10,000 free neurons/);
    expect(text).toMatch(/Waiting now: 3\./);
    expect(text).toMatch(/Resting: gemini-3 \(key-refused/);
    expect(text).not.toMatch(/gemini-4/);
    expect(text).not.toMatch(/down/);
  });

  it('writes lengths of time plainly', () => {
    expect(duration(45 * 60_000)).toBe('45 min');
    expect(duration(200 * 60_000)).toBe('3 h 20 min');
    expect(duration(3 * 86_400_000)).toBe('3 days');
  });
});

describe('the Durable Object\'s storage', () => {
  it('keeps the health, the day\'s counts and the rests across a restart, and clears old counts', () => {
    const sql = durableSql();
    const a = sqlStore(sql);
    a.setMeta('health', '{"down":1}');
    a.bump('2026-11-30', 'queued');
    a.bump('2026-11-30', 'queued', 2);
    a.bump('2026-10-01', 'queued');
    restStore(sql).rest('gemini-2', NOW + 1000, 'key-refused');
    const b = sqlStore(sql);
    expect(b.meta('health')).toBe('{"down":1}');
    expect(b.counts('2026-11-30')).toEqual({ queued: 3 });
    expect(restStore(sql).resting(NOW)).toEqual([{ name: 'gemini-2', until: NOW + 1000, why: 'key-refused' }]);
    expect(restStore(sql).resting(NOW + 1000)).toEqual([]);
    b.forget('2026-11-30', 0);
    expect(b.counts('2026-10-01')).toEqual({});
    expect(b.counts('2026-11-30')).toEqual({ queued: 3 });
  });

  it('starts with a healthy-enough state when nothing is saved, or the saved state is unreadable', () => {
    const store = memoryJobs();
    const backlog = new Backlog(store, { done: async () => {}, event: async () => {}, usage: async () => {} }, vi.fn(), config, () => {});
    expect(backlog.health()).toMatchObject({ lastOk: null, down: null, pauseUntil: 0 });
    store.setMeta('health', 'not json');
    expect(backlog.health()).toMatchObject({ lastOk: null, down: null });
    expect(STALL_MS).toBe(30_000);
  });
});
