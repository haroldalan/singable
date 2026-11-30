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
  ) {}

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
      void this.sink.event(day, 'queued', about(job)).catch(() => {});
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
    // The worker is free and nothing waits ahead: translated now, for this listener.
    const busy = this.busyKeys();
    if (busy.size < this.config.concurrency && this.store.ahead(job, busy) === 0 && this.budgetLeft(day)) {
      t = await inTime(this.run(job));
      if (t === LATE) this.wake(this.clock() + STALL_MS);
      else if (t) return { status: 200, translations: t };
    } else {
      this.wake(this.budgetLeft(day) ? now : tomorrow(now));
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
        void this.sink.event(day, 'translated', about(job, r)).catch(() => {});
        return r.translations;
      }
      if (r.why === 'busy') {
        void this.sink.event(day, 'ai-busy', about(job, r)).catch(() => {});
        return null;
      }
      const current = this.store.get(job.key) ?? job;
      const tries = current.tries + 1;
      if (tries >= MAX_TRIES) {
        this.store.remove(job.key);
        // The AI answered, unusably, to the last: the song itself is what it can't do. (An AI
        // that failed outright, say a key that stopped working, says nothing about the song.)
        if (r.why === 'bad') this.store.giveUp(job.key, now);
        void this.sink.event(day, r.why === 'bad' ? 'gave-up' : 'dropped', about(job, r)).catch(() => {});
      } else {
        this.store.put({ ...current, tries });
        void this.sink.event(day, r.why === 'bad' ? 'ai-bad-answer' : 'ai-failed', about(job, r)).catch(() => {});
      }
      return null;
    })().finally(() => {
      this.active.delete(job.key);
      if (this.store.size(this.busyKeys()) > 0) this.wake(this.clock());
    });
    this.active.set(job.key, p);
    return p;
  }

  /** The worker: translates waiting songs in turn, `concurrency` at a time. */
  async drain(): Promise<void> {
    const until = this.clock() + ROUND_MS;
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
      this.wake(!this.budgetLeft(utcDay(now)) ? tomorrow(now) : stalled ? now + STALL_MS : now);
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
    return { waiting: this.store.size(this.busyKeys()), translatingNow: this.active.size, today: this.store.usage(day), budget: this.config.dailyOutputTokens };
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
