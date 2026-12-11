// Lines here are made up, never a song's lyrics.
import { describe, expect, it, vi } from 'vitest';
import { Backlog, GIVE_UP_MS, KEEP_MS, MAX_TRIES, STALL_MS, type EventSong, type Sink } from '../src/backlog';
import { memoryJobs } from './memory';
import { UpstreamError, type Config, type Translate } from '../src/core';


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

/**
 * An AI that translates songs named 'ok...' and treats every other song as `other` says: how
 * the backlog learns the AI works, so a failure is the song's.
 */
const worksBut = (other: Translate) => vi.fn<Translate>(async (req) =>
  req.lines[0]!.startsWith('ok') ? { translations: req.lines.map((l) => `EN(${l})`), input: 1, output: 1, model: 'm' } : other(req));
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

    const bad = worksBut(async () => ({ translations: ['only one'], input: 1, output: 1, model: 'm' }));
    const two = setup(bad);
    await two.backlog.submit(song('ok'));
    for (let i = 0; i < MAX_TRIES; i++) await two.backlog.submit(song('two', `w${i}`));
    expect(two.store.get('two')).toBeNull();
    expect(two.events).toContain('gave-up');
  });

  it('remembers a song the AI couldn\'t translate: refused for a week without asking the AI, then tried anew', async () => {
    const bad = worksBut(async () => ({ translations: ['only one'], input: 1, output: 1, model: 'm' }));
    const { backlog, store, clock } = setup(bad);
    await backlog.submit(song('ok'));
    for (let i = 0; i < MAX_TRIES; i++) await backlog.submit(song('two', `w${i}`));
    const asked = bad.mock.calls.length;
    // Anyone asking now is told so at once: the AI isn't asked, nothing is kept or counted.
    expect(await backlog.submit(song('two', 'x'))).toEqual({ status: 409, error: 'the AI could not translate this song' });
    expect(bad).toHaveBeenCalledTimes(asked);
    expect(store.get('two')).toBeNull();
    expect(store.seenToday('2026-11-11', 'x')).toBe(0);
    // Other songs are translated as usual.
    expect((await backlog.submit(song('ok-three', 'x'))).status).toBe(200);
    // A week on it gets its tries again (the model may have changed).
    clock.now = NOW + GIVE_UP_MS + 1;
    await backlog.submit(song('ok-again', 'y'));
    expect((await backlog.submit(song('two', 'y'))).status).toBe(202);
    expect(bad.mock.calls.length).toBeGreaterThan(asked + 1);
  });

  it('doesn\'t hold an AI that failed outright against the song', async () => {
    const down = worksBut(async () => { throw new UpstreamError('401'); });
    const { backlog, store, events } = setup(down);
    await backlog.submit(song('ok'));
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

describe('the wait after a song that was not translated', () => {
  /** The Durable Object's alarm as translator.ts wakeAt keeps it: the earliest asked for wins. */
  function withAlarm(translate: Translate) {
    const store = memoryJobs();
    const { sink, events } = memorySink();
    const clock = { now: NOW };
    let at: number | null = null;
    const backlog = new Backlog(store, sink, translate, { ...config, targets: ['*'], dailyOutputTokens: 1_000_000, dailySongsPerVisitor: 50 }, (t) => { if (at === null || at > t) at = t; }, () => clock.now, [1, 1]);
    /** Fires the alarm while it is due, as the runtime does, without moving the clock. */
    const runDue = async () => { let n = 0; while (at !== null && at <= clock.now && n < 50) { at = null; n++; await backlog.drain(); } return n; };
    return { store, backlog, events, clock, alarm: () => at, setAlarm: (t: number) => { at = t; }, runDue };
  }
  const waiting = (name: string) => ({ key: name, target: 'en', language: 'ta', lines: [`${name} a`, `${name} b`], listeners: 1, firstSeen: NOW, lastSeen: NOW, tries: 0 });

  it('songs failing while the AI is known to work are tried again after STALL_MS, not at once', async () => {
    const ai = worksBut(async () => { throw new UpstreamError('workers ai: 5007: No such model'); });
    const { backlog, store, events, clock, alarm, setAlarm, runDue } = withAlarm(ai);
    expect((await backlog.submit(song('ok'))).status).toBe(200);
    for (const n of ['x1', 'x2', 'x3']) store.put(waiting(n));
    setAlarm(clock.now);
    expect(await runDue()).toBe(1);
    // One try each for the songs the workers took (two at a time), none dropped.
    expect(events.filter((e) => e === 'ai-failed')).toHaveLength(config.concurrency);
    expect(events).not.toContain('dropped');
    expect(store.size()).toBe(3);
    expect(alarm()).toBe(NOW + STALL_MS);
  });

  it('a busy AI: the worker comes back after STALL_MS', async () => {
    const ai = vi.fn<Translate>(async () => { throw new UpstreamError('workers ai: 3040: Capacity temporarily exceeded', true); });
    const { backlog, store, alarm } = withAlarm(ai);
    store.put(waiting('b'));
    await backlog.drain();
    expect(alarm()).toBe(NOW + STALL_MS);
  });

  it("a listener's song the AI answers badly keeps its other tries for later", async () => {
    const ai = worksBut(async () => ({ translations: ['one'], input: 1, output: 1, model: 'm' }));
    const { backlog, store, clock, alarm, runDue } = withAlarm(ai);
    await backlog.submit(song('ok'));
    expect((await backlog.submit(song('x'))).status).toBe(202);
    expect(alarm()).toBe(NOW + STALL_MS);
    await runDue();
    expect(store.get('x')?.tries).toBe(1);
    expect(store.gaveUpAt('x')).toBeNull();
    // 30 s on, the next try.
    clock.now += STALL_MS;
    await runDue();
    expect(store.get('x')?.tries).toBe(2);
  });

  it('after a song translated, the next waiting one starts at once', async () => {
    const ai = worksBut(async () => { throw new UpstreamError('never asked'); });
    const { backlog, store, alarm } = withAlarm(ai);
    store.put({ ...waiting('ok1'), firstSeen: NOW + 10 });
    expect((await backlog.submit(song('ok2'))).status).toBe(200);
    expect(alarm()).toBe(NOW);
  });
});
