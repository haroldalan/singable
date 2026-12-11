// The backlog: every song listeners have asked about that has no translation yet, translated in
// turn by one worker, a few songs at a time (CONCURRENCY), by the AIs in providers.ts. Runs inside a single
// Durable Object (translator.ts), so it sees every new song and knows exactly what is being
// translated. Translations already made never come here: index.ts serves them from the cache.
//
// A song is translated at once when the worker is free and nothing waits ahead; otherwise it
// waits its turn, most listeners first (each listener counted once a day), then the oldest.
// Its lyrics are kept only until it is translated, or dropped with it after 30 days.
//
// A song the AI answers unusably time after time (for some pairs of languages it gives the
// lines back unchanged, or writes another language) is dropped and remembered for a week, by
// its key alone: asked for again meanwhile, it is refused at once, and the AI isn't asked.
// Without that memory every request for such a song would start its tries over.
//
// But a failure counts against a song only while the AI is known to work: some song was
// translated within the last hour (HEALTHY_MS). Otherwise nobody can tell whether the song or
// the AI is at fault, so the song keeps its place and the worker waits, longer each time
// (BACKOFF_MS). When DOWN_AFTER different songs in a row have failed that way, the AI is taken
// to be down: the owner is told (alerts.ts), and songs wait, however long that lasts (up to
// KEEP_MS), instead of being dropped as on 2026-11-29, when a revoked key had every song
// dropped within a second of arriving. A listener's song is still tried at once (one at a
// time), so recovery is seen within minutes; the first song translated ends it, the owner is
// told, and the queue is worked through.
//
// When every AI is resting until a known time (a day's allowance spent), the worker sleeps
// until then instead of waking every STALL_MS to find nothing it can do.
import { askedChars, tomorrow, translateLines, utcDay, type Config, type Request, type Translate } from './core';

export interface Job {
  key: string;
  target: string;
  language: string | null;
  lines: string[];
  /** Listeners who asked for it, each counted once a day. */
  listeners: number;
  firstSeen: number;
  lastSeen: number;
  /** Failed attempts (a busy AI doesn't count). */
  tries: number;
}

export interface Usage {
  songs: number;
  input: number;
  output: number;
}

/** The backlog's storage: the Durable Object's SQLite (synchronous), or memory in tests. */
export interface JobStore {
  get(key: string): Job | null;
  put(job: Job): void;
  remove(key: string): void;
  /** Waiting songs in turn: most listeners first, then the oldest. Skips `except` (being translated). */
  next(limit: number, except: Set<string>): Job[];
  /** Waiting songs, `except` left out. */
  size(except?: Set<string>): number;
  /** Waiting songs ahead of this one, `except` left out. */
  ahead(job: Job, except: Set<string>): number;
  /**
   * Records that this listener asked for this song today; false if they already had. `chars` is
   * what it charges them: a new song's size (askedChars), nothing for a song already waiting.
   */
  markSeen(day: string, who: string, key: string, chars?: number): boolean;
  /** Songs this listener has asked about today. */
  seenToday(day: string, who: string): number;
  /** Characters of the new songs this listener has added today. */
  charsToday(day: string, who: string): number;
  usage(day: string): Usage;
  addUsage(day: string, input: number, output: number, songs: number): void;
  /** Small named state that survives a restart (the AI's health, alert times), as text. */
  meta(name: string): string | null;
  setMeta(name: string, value: string): void;
  /** Adds to one of the day's counts (for the daily summary). */
  bump(day: string, name: string, by?: number): void;
  /** The day's counts by name. */
  counts(day: string): Record<string, number>;
  /** Remembers, by its key alone, that the AI couldn't translate this song (at `now`). */
  giveUp(key: string, now: number): void;
  /** When the AI last couldn't translate this song; null if that never happened (or was forgotten). */
  gaveUpAt(key: string): number | null;
  /**
   * Drops listener records from before `day`, and songs nobody has asked for since `before`
   * (with their lyrics), and what was given up on before then. Returns the songs dropped.
   */
  forget(day: string, before: number): number;
}

/** What an event was about: the song's languages and size, and what the AI spent on it. */
export interface EventSong {
  language: string | null;
  target: string;
  lines: number;
  input?: number;
  output?: number;
  /** The model that translated it ('translated' only). */
  model?: string;
}

/**
 * Where finished translations go (the D1 database the cache reads), and the stats: events to
 * Analytics Engine (stats.ts), the day's AI usage to D1.
 */
export interface Sink {
  done(job: Job, translations: (string | null)[], model: string, now: number): Promise<void>;
  event(day: string, name: string, song: EventSong): Promise<void>;
  usage(day: string, input: number, output: number, songs: number): Promise<void>;
}

export type Submitted =
  | { status: 200; translations: (string | null)[] }
  | { status: 202; position: number }
  /** The AI couldn't translate this song when it was last tried: not tried again for a while. */
  | { status: 409; error: string }
  | { status: 429; error: string; retryAfter: number };

/** Failed attempts before a song is dropped. */
export const MAX_TRIES = 3;
/**
 * How long a song the AI couldn't translate is refused without asking the AI again. Then it
 * gets its tries anew: the model or the service may have changed (a new prompt version asks
 * at once, since it changes the song's key).
 */
export const GIVE_UP_MS = 7 * 86_400_000;
/** Songs nobody asked for in this long leave the backlog, with their lyrics. */
export const KEEP_MS = 30 * 86_400_000;
/** How long one round of the worker runs before handing over to the next alarm. */
export const ROUND_MS = 5 * 60_000;
/** After a busy or failed AI, how long the worker waits. */
export const STALL_MS = 30_000;
/**
 * How long a listener's request waits for its translation before it is answered "queued": the
 * extension gives up after 40 s, and the AI may take far longer (45 s a try, with retries).
 */
export const ANSWER_WITHIN_MS = 25_000;

/** How long after the last song translated the AI still counts as working (see the top). */
export const HEALTHY_MS = 60 * 60_000;
/** Different songs failing in a row, none translated, before the AI is taken to be down. */
export const DOWN_AFTER = 5;
/** How long the worker waits after each failure while the AI isn't known to work. */
export const BACKOFF_MS = [30_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 3_600_000];

/** The AI's health as the backlog sees it, kept in the store's meta (survives a restart). */
export interface Health {
  /** When a song was last translated; null before the first. */
  lastOk: number | null;
  /** Songs (keys) that failed since then, while the AI wasn't known to work; at most DOWN_AFTER. */
  failing: string[];
  /** When the AI was taken to be down; null while it isn't. */
  down: number | null;
  /** How many failures in a row: picks the wait in BACKOFF_MS. */
  step: number;
  /** The worker starts nothing before this (ms). */
  pauseUntil: number;
  /** The last failure, for the alert. */
  lastError: string;
}

const NEW_HEALTH: Health = { lastOk: null, failing: [], down: null, step: 0, pauseUntil: 0, lastError: '' };

/** Tells the owner something (alerts.ts): `kind` names it, so repeats can be held back. */
export type Notify = (kind: string, text: string) => void;

/** A time for a message: "2026-11-30 09:18 UTC". */
export const utcTime = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** A length of time for a message: "45 min", "3 h 20 min", "2 days". */
export function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
  return `${Math.round(min / 1440)} days`;
}

/** A translation that wasn't ready in time to answer with (it carries on). */
const LATE = Symbol('late');

/** One request's waiting time, `ms` in all however many translations it waits for; `end` stops its timer. */
function patience(ms: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const out = new Promise<typeof LATE>((r) => { timer = setTimeout(() => r(LATE), ms); });
  return { for: <T>(p: Promise<T>) => Promise.race([p, out]), end: () => clearTimeout(timer) };
}

export class Backlog {
  /** Songs being translated now, by key, with their translation to come (null: none this time). */
  private active = new Map<string, Promise<(string | null)[] | null>>();

  constructor(
    private store: JobStore,
    private sink: Sink,
    private translate: Translate,
    private config: Config,
    /** Asks for drain() to run at this time (the Durable Object's alarm). */
    private wake: (at: number) => void,
    private clock: () => number = Date.now,
    private busyWaitsMs?: number[],
    private answerWithinMs = ANSWER_WITHIN_MS,
    private notify: Notify = () => {},
  ) {}

  /** The AI's health (see the top of this file). */
  health(): Health {
    try {
      const saved = this.store.meta('health');
      return saved ? { ...NEW_HEALTH, ...(JSON.parse(saved) as Partial<Health>) } : { ...NEW_HEALTH };
    } catch {
      return { ...NEW_HEALTH };
    }
  }

  private saveHealth(h: Health): void {
    this.store.setMeta('health', JSON.stringify(h));
  }

  /** When the worker may start songs again: now, or later after failures (see the top). */
  private resumeAt(now: number): number {
    return Math.max(now, this.health().pauseUntil);
  }

  /** An event to the stats (Analytics Engine) and the day's counts (the daily summary). */
  private emit(day: string, what: string, song: EventSong): void {
    void this.sink.event(day, what, song).catch(() => {});
    try {
      this.store.bump(day, what);
      if (what === 'translated' && song.model) {
        this.store.bump(day, `translated:${song.model}`);
        this.store.bump(day, `input:${song.model}`, song.input ?? 0);
        this.store.bump(day, `output:${song.model}`, song.output ?? 0);
      }
    } catch (e) {
      console.error(`counts: ${String((e as Error)?.message || e)}`);
    }
  }

  /** A song was translated: the AI works. If it was down, the owner is told it is back. */
  private translated(now: number, day: string, job: Job, model: string): void {
    const h = this.health();
    if (h.down !== null) {
      const waiting = this.store.size(); // the song in hand too
      this.emit(day, 'ai-back', about(job));
      this.notify('back', `AI translations are back (${model}), after ${duration(now - h.down)} down. ${waiting ? `${waiting} queued song${waiting === 1 ? '' : 's'} are being translated now.` : 'No songs were waiting.'}`);
    }
    this.saveHealth({ ...NEW_HEALTH, lastOk: now });
  }

  /**
   * A song failed while the AI isn't known to work: the song keeps its place and its tries,
   * and the worker waits, longer each time. DOWN_AFTER different songs in a row: the AI is down.
   */
  private unsure(now: number, day: string, job: Job, r: { why: string; detail?: string; input: number; output: number }): void {
    const h = this.health();
    if (!h.failing.includes(job.key)) h.failing = [...h.failing, job.key].slice(-DOWN_AFTER);
    h.lastError = r.detail || r.why;
    // The wait grows only when a try after the last wait fails: a listener's song failing during
    // the wait leaves it as it is (otherwise a few listeners would make it 6 hours in seconds).
    if (now >= h.pauseUntil) {
      h.pauseUntil = now + BACKOFF_MS[Math.min(h.step, BACKOFF_MS.length - 1)]!;
      h.step++;
    }
    this.emit(day, r.why === 'bad' ? 'ai-bad-answer' : 'ai-failed', about(job, r));
    if (h.down === null && h.failing.length >= DOWN_AFTER) {
      h.down = now;
      const waiting = this.store.size(); // the song in hand too
      this.emit(day, 'ai-down', about(job));
      this.notify('down', [
        `AI translations have stopped: the last ${DOWN_AFTER} different songs all failed, and none has been translated since ${h.lastOk === null ? 'the server started' : utcTime(h.lastOk)}.`,
        `Last error: ${h.lastError.slice(0, 400)}`,
        `Listeners see Google's translations meanwhile. Songs stay in the queue (${waiting} waiting) and the server tries again with longer waits; a listener's new song is still tried at once. You'll get a message when it's back.`,
      ].join('\n'));
    }
    this.saveHealth(h);
  }

  private busyKeys = () => new Set(this.active.keys());
  private budgetLeft = (day: string) => this.store.usage(day).output < this.config.dailyOutputTokens;

  /** Whether a new song of `chars` would take this listener past a daily limit: songs, or their size. */
  private overDailyLimit(day: string, who: string, chars: number): boolean {
    const { dailySongsPerVisitor, dailyCharsPerVisitor } = this.config;
    if (this.store.seenToday(day, who) >= dailySongsPerVisitor) return true;
    return dailyCharsPerVisitor > 0 && this.store.charsToday(day, who) + chars > dailyCharsPerVisitor;
  }

  /**
   * A listener asks for a song that has no translation yet. Answered within answerWithinMs:
   * a translation not ready by then carries on, and the listener is told it is queued.
   */
  async submit(req: Request & { key: string; who: string }): Promise<Submitted> {
    const wait = patience(this.answerWithinMs);
    try {
      return await this.answer(req, wait.for);
    } finally {
      wait.end();
    }
  }

  /** submit, waiting for translations only as long as `inTime` allows. */
  private async answer(req: Request & { key: string; who: string }, inTime: <T>(p: Promise<T>) => Promise<T | typeof LATE>): Promise<Submitted> {
    const now = this.clock();
    const day = utcDay(now);
    const running = this.active.get(req.key);
    let t = running ? await inTime(running) : null;
    if (t && t !== LATE) return { status: 200, translations: t };

    let job = this.store.get(req.key);
    // Tried and given up on lately: refused before anything is counted, kept or asked.
    const gaveUpAt = job ? null : this.store.gaveUpAt(req.key);
    if (gaveUpAt !== null && now - gaveUpAt < GIVE_UP_MS) return { status: 409, error: 'the AI could not translate this song' };
    // Only a new song counts against its listener's day; joining one already waiting is free.
    const chars = job ? 0 : askedChars(req.lines);
    if (!job) {
      if (this.overDailyLimit(day, req.who, chars)) {
        return { status: 429, error: 'daily limit for this address', retryAfter: Math.ceil((tomorrow(now) - now) / 1000) };
      }
      job = { key: req.key, target: req.target, language: req.language, lines: req.lines, listeners: 0, firstSeen: now, lastSeen: now, tries: 0 };
      // In which pair of languages: counted with the song's languages, nothing about who asked.
      this.emit(day, 'queued', about(job));
    }
    if (this.store.markSeen(day, req.who, req.key, chars)) job.listeners++;
    job.lastSeen = now;
    job.lines = req.lines;
    job.language = req.language ?? job.language;
    this.store.put(job);

    if (t === LATE) {
      // Answered before its translation is done: should the Durable Object be evicted meanwhile,
      // the worker finds the song still waiting.
      this.wake(this.clock() + STALL_MS);
      return this.queued(job);
    }
    // The worker is free and nothing waits ahead: translated now, for this listener. While the AI
    // is down, or the worker paused after failures, a listener's song is still tried, one at a
    // time, songs waiting ahead or not: how a recovery is noticed.
    const busy = this.busyKeys();
    const h = this.health();
    const probing = h.down !== null || h.pauseUntil > now;
    const free = probing ? busy.size === 0 : busy.size < this.config.concurrency && this.store.ahead(job, busy) === 0;
    if (free && this.budgetLeft(day)) {
      t = await inTime(this.run(job));
      if (t === LATE) this.wake(this.clock() + STALL_MS);
      else if (t) return { status: 200, translations: t };
    } else {
      this.wake(this.budgetLeft(day) ? this.resumeAt(now) : tomorrow(now));
    }
    return this.queued(job);
  }

  /** "Queued", with the song's place among those waiting. */
  private queued(job: Job): Submitted {
    return { status: 202, position: this.store.ahead(job, this.busyKeys()) + 1 };
  }

  /** Translates one song; null when it isn't translated this time (it stays queued, or is dropped). */
  private run(job: Job): Promise<(string | null)[] | null> {
    const existing = this.active.get(job.key);
    if (existing) return existing;
    const p = (async () => {
      const r = await translateLines(job, this.translate, this.busyWaitsMs);
      const now = this.clock();
      const day = utcDay(now);
      if (r.input || r.output) {
        this.store.addUsage(day, r.input, r.output, r.ok ? 1 : 0);
        void this.sink.usage(day, r.input, r.output, r.ok ? 1 : 0).catch(() => {});
      }
      if (r.ok) {
        await this.sink.done(job, r.translations, r.model, now);
        this.store.remove(job.key); // its lyrics go with it
        this.emit(day, 'translated', about(job, r));
        this.translated(now, day, job, r.model);
        return r.translations;
      }
      if (r.why === 'busy') {
        this.emit(day, 'ai-busy', about(job, r));
        // Every AI resting until a known time: the worker sleeps until then.
        if (r.retryAt !== undefined) this.saveHealth({ ...this.health(), pauseUntil: r.retryAt });
        return null;
      }
      const h = this.health();
      if (h.down !== null || h.lastOk === null || now - h.lastOk >= HEALTHY_MS) {
        this.unsure(now, day, job, r);
        return null;
      }
      const current = this.store.get(job.key) ?? job;
      const tries = current.tries + 1;
      if (tries >= MAX_TRIES) {
        this.store.remove(job.key);
        // The AI answered, unusably, to the last: the song itself is what it can't do. (An AI
        // that failed outright, say a key that stopped working, says nothing about the song.)
        if (r.why === 'bad') this.store.giveUp(job.key, now);
        this.emit(day, r.why === 'bad' ? 'gave-up' : 'dropped', about(job, r));
      } else {
        this.store.put({ ...current, tries });
        this.emit(day, r.why === 'bad' ? 'ai-bad-answer' : 'ai-failed', about(job, r));
      }
      return null;
    })().then(
      (t) => { this.ended(job, t !== null); return t; },
      (e: unknown) => { this.ended(job, false); throw e; },
    );
    this.active.set(job.key, p);
    return p;
  }

  /**
   * A song's turn is over: the worker is woken for the songs still waiting. After a song that
   * wasn't translated, not before STALL_MS, as drain() asks: the Durable Object keeps the
   * earliest alarm asked for (translator.ts wakeAt), so a wake "now" from here would win, and a
   * failing song, still first in line, was tried again at once: all its tries within a second
   * (2026-12-11, seen on a local server with the AI broken: three songs dropped in 0.42 s).
   */
  private ended(job: Job, translated: boolean): void {
    this.active.delete(job.key);
    if (this.store.size(this.busyKeys()) === 0) return;
    const now = this.clock();
    this.wake(translated ? this.resumeAt(now) : Math.max(now + STALL_MS, this.resumeAt(now)));
  }

  /** The worker: translates waiting songs in turn, `concurrency` at a time. */
  async drain(): Promise<void> {
    const start = this.clock();
    // Paused after failures, or until an AI's rest ends: back then, not before.
    if (this.health().pauseUntil > start) {
      if (this.store.size(this.busyKeys()) > 0) this.wake(this.resumeAt(start));
      return;
    }
    const until = start + ROUND_MS;
    let stalled = false;
    const worker = async () => {
      while (!stalled && this.clock() < until && this.budgetLeft(utcDay(this.clock()))) {
        const [job] = this.store.next(1, this.busyKeys());
        if (!job) return;
        if (!(await this.run(job))) stalled = true;
      }
    };
    const free = Math.max(0, this.config.concurrency - this.active.size);
    await Promise.all(Array.from({ length: free }, worker));
    const now = this.clock();
    if (free > 0 && this.store.size(this.busyKeys()) > 0) {
      this.wake(!this.budgetLeft(utcDay(now)) ? tomorrow(now) : stalled ? Math.max(now + STALL_MS, this.resumeAt(now)) : now);
    } else if (this.active.size > 0) {
      // Songs are still being translated for listeners (submit), with no worker free or nothing
      // else waiting. Each wakes the worker itself when it finishes (run); this later look is
      // for a Durable Object evicted before then. (Waking at once here would loop until one ends.)
      this.wake(now + STALL_MS);
    }
  }

  /** The daily tidy-up. */
  cleanUp(): number {
    const now = this.clock();
    return this.store.forget(utcDay(now), now - KEEP_MS);
  }

  /** What the backlog holds now (no lyrics). */
  status() {
    const day = utcDay(this.clock());
    const h = this.health();
    return {
      waiting: this.store.size(this.busyKeys()), translatingNow: this.active.size, today: this.store.usage(day), budget: this.config.dailyOutputTokens,
      ai: { down: h.down !== null, downSince: h.down, lastTranslated: h.lastOk, failingSongs: h.failing.length, pausedUntil: h.pauseUntil > this.clock() ? h.pauseUntil : null },
    };
  }
}

/** An event's song: its languages and number of lines, and the AI's tokens (and model) for this attempt. */
function about(job: Job, spent?: { input: number; output: number; model?: string }): EventSong {
  return {
    language: job.language, target: job.target, lines: job.lines.length,
    ...(spent ? { input: spent.input, output: spent.output } : {}),
    ...(spent?.model ? { model: spent.model } : {}),
  };
}
