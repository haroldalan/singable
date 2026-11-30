// Lines here are made up, never a song's lyrics.
import { describe, expect, it, vi } from 'vitest';
import { Backlog, GIVE_UP_MS, KEEP_MS, MAX_TRIES, STALL_MS, type EventSong, type Job, type JobStore, type Sink, type Usage } from '../src/backlog';
import { UpstreamError, type Config, type Translate } from '../src/core';

export function memoryJobs(): JobStore & { jobs: Map<string, Job> } {
  const jobs = new Map<string, Job>();
  /** `day|who|key` -> the characters it charged. */
  const seen = new Map<string, number>();
  const usage = new Map<string, Usage>();
  const givenUp = new Map<string, number>();
  const waiting = (except: Set<string>) =>
    [...jobs.values()].filter((j) => !except.has(j.key)).sort((a, b) => b.listeners - a.listeners || a.firstSeen - b.firstSeen);
  return {
    jobs,
    get: (k) => (jobs.has(k) ? structuredClone(jobs.get(k)!) : null),
    put: (j) => { jobs.set(j.key, structuredClone(j)); },
    remove: (k) => { jobs.delete(k); },
    next: (n, except) => waiting(except).slice(0, n),
    size: (except = new Set()) => waiting(except).length,
    // As sqlstore.ts counts them (test/sql.test.ts), also for a song that is itself in `except`.
    ahead: (job, except) => waiting(except).filter((j) => j.listeners > job.listeners || (j.listeners === job.listeners && j.firstSeen < job.firstSeen)).length,
    markSeen: (d, w, k, chars = 0) => {
      const id = `${d}|${w}|${k}`;
      const first = !seen.has(id);
      seen.set(id, (seen.get(id) ?? 0) + chars);
      return first;
    },
    seenToday: (d, w) => [...seen.keys()].filter((s) => s.startsWith(`${d}|${w}|`)).length,
    charsToday: (d, w) => [...seen].filter(([s]) => s.startsWith(`${d}|${w}|`)).reduce((n, [, chars]) => n + chars, 0),
    usage: (d) => usage.get(d) ?? { songs: 0, input: 0, output: 0 },
    addUsage: (d, i, o, s) => {
      const u = usage.get(d) ?? { songs: 0, input: 0, output: 0 };
      usage.set(d, { songs: u.songs + s, input: u.input + i, output: u.output + o });
    },
    giveUp: (k, now) => { givenUp.set(k, now); },
    gaveUpAt: (k) => givenUp.get(k) ?? null,
    forget: (day, before) => {
      for (const s of [...seen.keys()]) if (s.slice(0, 10) < day) seen.delete(s);
      for (const [k, at] of [...givenUp]) if (at < before) givenUp.delete(k);
      let n = 0;
      for (const j of [...jobs.values()]) if (j.lastSeen < before) { jobs.delete(j.key); n++; }
      return n;
    },
  };
}

function memorySink() {
  const done = new Map<string, (string | null)[]>();
  const models = new Map<string, string>();
  const events: string[] = [];
  const songs: EventSong[] = [];
  const sink: Sink = {
    done: async (job, tr, model) => { done.set(job.key, tr); models.set(job.key, model); },
    event: async (_d, e, s) => { events.push(e); songs.push(s); },
    usage: async () => {},
  };
  return { sink, done, models, events, songs };
}

const config: Config = { targets: ['en'], dailyOutputTokens: 1000, dailySongsPerVisitor: 5, dailyCharsPerVisitor: 0, concurrency: 2 };
const NOW = Date.UTC(2026, 10, 11, 12);

/** An AI that answers when told to: release(n) lets n waiting calls finish. */
function heldAi() {
  const waiting: (() => void)[] = [];
  let peak = 0;
  let now = 0;
  const translate = vi.fn<Translate>(async ({ lines }) => {
    now++;
    peak = Math.max(peak, now);
    await new Promise<void>((r) => waiting.push(r));
    now--;
    return { translations: lines.map((l) => `EN(${l})`), input: 10, output: 20, model: 'm' };
  });
  return { translate, release: (n = 1) => { for (const r of waiting.splice(0, n)) r(); }, waiting: () => waiting.length, peak: () => peak };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const song = (name: string, who = 'a') => ({ key: name, target: 'en', language: 'ta', lines: [`${name} vari onru`, `${name} vari irandu`], who });

function setup(translate: Translate, c: Config = config, answerWithinMs?: number) {
  const store = memoryJobs();
  const { sink, done, models, events, songs } = memorySink();
  const wakes: number[] = [];
  const clock = { now: NOW };
  const backlog = new Backlog(store, sink, translate, c, (at) => wakes.push(at), () => clock.now, [1, 1], answerWithinMs);
  return { store, backlog, done, models, events, songs, wakes, clock };
}

describe('the backlog', () => {
  it('translates at once when the worker is free, keeps the translation, and drops the lyrics', async () => {
    const ai = vi.fn<Translate>(async ({ lines }) => ({ translations: lines.map((l) => `EN(${l})`), input: 10, output: 20, model: 'gemma' }));
    const { store, backlog, done, models, events, songs } = setup(ai);
    expect(await backlog.submit(song('one'))).toEqual({ status: 200, translations: ['EN(one vari onru)', 'EN(one vari irandu)'] });
    expect(done.get('one')).toEqual(['EN(one vari onru)', 'EN(one vari irandu)']);
    expect(store.jobs.size).toBe(0);
    expect(events).toEqual(['queued', 'translated']);
    // Kept, and counted, with the model that made it.
    expect(models.get('one')).toBe('gemma');
    expect(songs[1]).toMatchObject({ model: 'gemma', input: 10, output: 20 });
  });

  it('queues songs once two are being translated, and never asks the AI for more at a time', async () => {
    const ai = heldAi();
    const { backlog, wakes } = setup(ai.translate);
    const a = backlog.submit(song('one'));
    const b = backlog.submit(song('two'));
    await tick();
    expect(await backlog.submit(song('three'))).toEqual({ status: 202, position: 1 });
    expect(wakes.length).toBeGreaterThan(0);
    // The worker's round can't start a third while two are running.
    const round = backlog.drain();
    await tick();
    expect(ai.waiting()).toBe(2);
    ai.release(2);
    await Promise.all([a, b]);
    await tick();
    ai.release(1);
    await round;
    await tick();
    ai.release(5);
    expect(ai.peak()).toBe(2);
  });

  it('works through the backlog most-listened first, each listener counted once a day', async () => {
    const order: string[] = [];
    const ai = vi.fn<Translate>(async ({ lines }) => {
      order.push(lines[0]!.split(' ')[0]!);
      return { translations: lines.map((l) => `EN(${l})`), input: 1, output: 1, model: 'm' };
    });
    const { store, backlog } = setup(ai, { ...config, concurrency: 0 }); // nothing is translated on request
    await backlog.submit(song('quiet', 'a'));
    await backlog.submit(song('loud', 'a'));
    await backlog.submit(song('loud', 'b'));
    await backlog.submit(song('loud', 'b')); // the same listener again: not counted
    expect(store.get('loud')!.listeners).toBe(2);
    const worker = new Backlog(store, memorySink().sink, ai, { ...config, concurrency: 1 }, () => {}, () => NOW, [1, 1]);
    await worker.drain();
    expect(order).toEqual(['loud', 'quiet']);
  });

  it('limits how many songs one listener adds in a day', async () => {
    const ai = vi.fn<Translate>(async ({ lines }) => ({ translations: lines.map((l) => `EN(${l})`), input: 1, output: 1, model: 'm' }));
    const { backlog } = setup(ai, { ...config, dailySongsPerVisitor: 2 });
    expect((await backlog.submit(song('one'))).status).toBe(200);
    expect((await backlog.submit(song('two'))).status).toBe(200);
    expect(await backlog.submit(song('three'))).toMatchObject({ status: 429, error: 'daily limit for this address' });
    expect((await backlog.submit(song('three', 'b'))).status).toBe(200);
  });

  it('limits the size of the new songs one listener adds in a day', async () => {
    const ai = vi.fn<Translate>(async ({ lines }) => ({ translations: lines.map((l) => `EN(${l})`), input: 1, output: 1, model: 'm' }));
    const big = (name: string, who = 'a') => ({ ...song(name, who), lines: [`${name} ${'la'.repeat(20)}`, '♪', `${name} ${'la'.repeat(20)}`] }); // 44 characters, asked once
    const { store, backlog } = setup(ai, { ...config, dailyCharsPerVisitor: 100 });
    expect((await backlog.submit(big('one'))).status).toBe(200);
    expect((await backlog.submit(big('two'))).status).toBe(200);
    expect(store.charsToday('2026-11-11', 'a')).toBe(88);
    const refused = await backlog.submit(big('six'));
    expect(refused).toEqual({ status: 429, error: 'daily limit for this address', retryAfter: 12 * 3600 });
    expect(store.get('six')).toBeNull();
    expect(ai).toHaveBeenCalledTimes(2);
    // A smaller song still fits; another listener has their own day; no limit when it is 0.
    expect((await backlog.submit({ ...song('s'), lines: ['s la la la'] })).status).toBe(200);
    expect((await backlog.submit(big('six', 'b'))).status).toBe(200);
    const unlimited = setup(ai, { ...config, dailyCharsPerVisitor: 0 });
    for (const name of ['one', 'two', 'six']) expect((await unlimited.backlog.submit(big(name))).status).toBe(200);
  });

  it('charges only the listener who adds a song, not those who join it while it waits', async () => {
    const ai = vi.fn<Translate>(async ({ lines }) => ({ translations: lines.map((l) => `EN(${l})`), input: 1, output: 1, model: 'm' }));
    const { store, backlog } = setup(ai, { ...config, concurrency: 0, dailyCharsPerVisitor: 40 }); // nothing is translated on request
    expect((await backlog.submit(song('one', 'a'))).status).toBe(202); // 28 characters
    expect((await backlog.submit(song('one', 'b'))).status).toBe(202);
    expect((await backlog.submit(song('one', 'a'))).status).toBe(202); // asked again: not charged again
    expect(store.charsToday('2026-11-11', 'a')).toBe(28);
    expect(store.charsToday('2026-11-11', 'b')).toBe(0);
    expect(store.get('one')!.listeners).toBe(2);
    expect((await backlog.submit(song('two', 'b'))).status).toBe(202); // b's first new song
    expect((await backlog.submit(song('six', 'b'))).status).toBe(429);
    // With no room for a new song, a listener can still join one that is already waiting.
    expect((await backlog.submit(song('six', 'a'))).status).toBe(429);
    expect((await backlog.submit(song('two', 'a'))).status).toBe(202);
  });

  it('stops for the day when the allowance is used, and wakes at midnight UTC', async () => {
    const ai = vi.fn<Translate>(async ({ lines }) => ({ translations: lines.map((l) => `EN(${l})`), input: 1, output: 1000, model: 'm' }));
    const { backlog, wakes } = setup(ai);
    expect((await backlog.submit(song('one'))).status).toBe(200);
    expect(await backlog.submit(song('two'))).toEqual({ status: 202, position: 1 });
    expect(wakes.at(-1)).toBe(Date.UTC(2026, 10, 12));
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it('keeps a song when the AI is busy, and drops it after repeated bad answers', async () => {
    const busy = vi.fn<Translate>(async () => { throw new UpstreamError('429', true); });
    const one = setup(busy);
    expect(await one.backlog.submit(song('one'))).toEqual({ status: 202, position: 1 });
    expect(one.store.get('one')!.tries).toBe(0);

    const bad = vi.fn<Translate>(async () => ({ translations: ['only one'], input: 1, output: 1, model: 'm' }));
    const two = setup(bad);
    for (let i = 0; i < MAX_TRIES; i++) await two.backlog.submit(song('two', `w${i}`));
    expect(two.store.get('two')).toBeNull();
    expect(two.events).toContain('gave-up');
  });

  it('remembers a song the AI couldn\'t translate: refused for a week without asking the AI, then tried anew', async () => {
    const bad = vi.fn<Translate>(async () => ({ translations: ['only one'], input: 1, output: 1, model: 'm' }));
    const { backlog, store, clock } = setup(bad);
    for (let i = 0; i < MAX_TRIES; i++) await backlog.submit(song('two', `w${i}`));
    const asked = bad.mock.calls.length;
    // Anyone asking now is told so at once: the AI isn't asked, nothing is kept or counted.
    expect(await backlog.submit(song('two', 'x'))).toEqual({ status: 409, error: 'the AI could not translate this song' });
    expect(bad).toHaveBeenCalledTimes(asked);
    expect(store.get('two')).toBeNull();
    expect(store.seenToday('2026-11-11', 'x')).toBe(0);
    // Other songs are translated as usual.
    expect((await backlog.submit(song('three', 'x'))).status).toBe(202);
    // A week on it gets its tries again (the model may have changed).
    clock.now = NOW + GIVE_UP_MS + 1;
    expect((await backlog.submit(song('two', 'y'))).status).toBe(202);
    expect(bad.mock.calls.length).toBeGreaterThan(asked + 1);
  });

  it('doesn\'t hold an AI that failed outright against the song', async () => {
    const down = vi.fn<Translate>(async () => { throw new UpstreamError('401'); });
    const { backlog, store, events } = setup(down);
    for (let i = 0; i < MAX_TRIES; i++) await backlog.submit(song('two', `w${i}`));
    expect(events).toContain('dropped');
    expect(store.gaveUpAt('two')).toBeNull();
    // Asked for again, it waits its turn again.
    expect((await backlog.submit(song('two', 'x'))).status).toBe(202);
  });

  it('shares one translation between listeners asking at the same moment', async () => {
    const ai = heldAi();
    const { backlog } = setup(ai.translate);
    const a = backlog.submit(song('one', 'a'));
    await tick();
    const b = backlog.submit(song('one', 'b'));
    await tick();
    ai.release(1);
    expect(await a).toMatchObject({ status: 200 });
    expect(await b).toMatchObject({ status: 200 });
    expect(ai.translate).toHaveBeenCalledTimes(1);
  });

  it('answers "queued" when the translation takes too long, and keeps it when it arrives', async () => {
    const ai = heldAi();
    const { store, backlog, done, events, wakes } = setup(ai.translate, config, 20);
    const started = Date.now();
    expect(await backlog.submit(song('one', 'a'))).toEqual({ status: 202, position: 1 });
    expect(Date.now() - started).toBeLessThan(1000);
    // Looked at again later, in case the Durable Object is evicted before it finishes.
    expect(wakes).toEqual([NOW + STALL_MS]);
    expect(store.get('one')).not.toBeNull();

    // Someone else asks while it is still being translated: the same, and the AI isn't asked twice.
    expect(await backlog.submit(song('one', 'b'))).toEqual({ status: 202, position: 1 });
    expect(store.get('one')!.listeners).toBe(2);
    expect(ai.translate).toHaveBeenCalledTimes(1);
    expect(backlog.status()).toMatchObject({ waiting: 0, translatingNow: 1 });

    ai.release(1);
    await tick();
    expect(done.get('one')).toEqual(['EN(one vari onru)', 'EN(one vari irandu)']);
    expect(store.jobs.size).toBe(0);
    expect(events).toEqual(['queued', 'translated']);
    expect(backlog.status()).toMatchObject({ waiting: 0, translatingNow: 0, today: { songs: 1, input: 10, output: 20 } });
  });

  it('answers with a translation that arrives while a later listener waits', async () => {
    const ai = heldAi();
    const { backlog } = setup(ai.translate, config, 40);
    expect((await backlog.submit(song('one', 'a'))).status).toBe(202);
    const b = backlog.submit(song('one', 'b'));
    await tick();
    ai.release(1);
    expect(await b).toEqual({ status: 200, translations: ['EN(one vari onru)', 'EN(one vari irandu)'] });
    expect(ai.translate).toHaveBeenCalledTimes(1);
  });

  it('waits no longer in all when a translation fails and is tried again', async () => {
    // The first try gives two unusable answers (150 ms in all); the song is then tried again
    // for the second listener, with an AI that doesn't answer: 50 ms of their 200 are left.
    const held: (() => void)[] = [];
    let calls = 0;
    const ai = vi.fn<Translate>(async () => {
      if (++calls <= 2) await new Promise((r) => setTimeout(r, 75));
      else await new Promise<void>((r) => held.push(r));
      return { translations: ['only one'], input: 1, output: 1, model: 'm' };
    });
    const { backlog } = setup(ai, config, 200);
    const a = backlog.submit(song('one', 'a'));
    await tick();
    const started = Date.now();
    expect((await backlog.submit(song('one', 'b'))).status).toBe(202);
    expect(Date.now() - started).toBeLessThan(300); // 350 or more had the second try been waited for afresh
    expect((await a).status).toBe(202);
    expect(ai).toHaveBeenCalledTimes(3);
    for (const r of held) r();
  });

  it('does not wake the worker at once when it has no slot free', async () => {
    const ai = heldAi();
    const { backlog, wakes } = setup(ai.translate);
    const a = backlog.submit(song('one'));
    const b = backlog.submit(song('two'));
    await tick();
    expect((await backlog.submit(song('three'))).status).toBe(202);
    wakes.length = 0;
    await backlog.drain(); // both slots taken by listeners' requests: nothing to start
    expect(wakes).toEqual([NOW + STALL_MS]);
    ai.release(2);
    await Promise.all([a, b]);
    expect(wakes.at(-1)).toBe(NOW); // a slot is free: the song that finished wakes the worker
    ai.release(5);
  });

  it('forgets songs nobody asked for in 30 days, with their lyrics', async () => {
    const ai = vi.fn<Translate>(async () => { throw new UpstreamError('429', true); });
    const { store, backlog } = setup(ai);
    await backlog.submit(song('old'));
    store.put({ ...store.get('old')!, lastSeen: NOW - KEEP_MS - 1 });
    await backlog.submit(song('new'));
    expect(backlog.cleanUp()).toBe(1);
    expect(store.get('old')).toBeNull();
    expect(store.get('new')).not.toBeNull();
  });
});

describe('the backlog\'s events', () => {
  it('say which languages and how many lines, what the AI spent and which model, never who asked or the lyrics', async () => {
    const ai = vi.fn<Translate>(async ({ lines }) => ({ translations: lines.map((l) => `EN(${l})`), input: 10, output: 20, model: 'm' }));
    const { backlog, events, songs } = setup(ai);
    await backlog.submit(song('one'));
    expect(events).toEqual(['queued', 'translated']);
    expect(songs).toEqual([
      { language: 'ta', target: 'en', lines: 2 },
      { language: 'ta', target: 'en', lines: 2, input: 10, output: 20, model: 'm' },
    ]);
  });
});
