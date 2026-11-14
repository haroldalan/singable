// The songs whose lyrics we have seen, with their processed versions. Results belong to
// their song: a lyrics list on screen is matched to the song it shares the most lines with
// (View), and decorated from that song only, so an identical line in another song (a
// kanji line in a Chinese and a Japanese song, "Tera" in two Hindi songs) never borrows
// the wrong romanization or restored script.
import type { Processed, Settings } from '../shared/types';
import { hash } from '../shared/hash';
import { unswap } from '../shared/align';

export interface LineInfo {
  romanized?: string | null;
  /** By target language. */
  translated?: Record<string, string | null>;
}

type State = 'no' | 'pending' | 'done' | 'failed';

export interface Song {
  key: string;
  /** The song's lines (normalized), in the song's own script. */
  lines: string[];
  /**
   * Restored songs: the romanized lines Spotify shows, line for line with `lines`.
   * A list showing these is this song, drawn before its original script arrived.
   */
  shown?: string[];
  language: string | null;
  romanized: (string | null)[] | null;
  translated: Record<string, (string | null)[]>;
  romanizeState: State;
  translateState: Record<string, State>;
  /** The AI translation server's translations, by target language: shown over Google's. */
  ai: Record<string, (string | null)[]>;
  aiState: Record<string, State>;
  translateError?: string;
  script?: string | null;
  /** The romanization is a stopgap (Google unreachable, a kanji unread): asked for again later. */
  stopgap?: boolean;
  /** Shown in a lyrics view at least once (Spotify fetches the next song's lyrics ahead of time). */
  onScreen?: boolean;
}

/** A line on screen, resolved against its song. */
export interface ResolvedLine {
  song: Song;
  /** The song's own line (original script). */
  original: string;
  /** True when the screen shows Spotify's romanized line rather than `original`. */
  aliased: boolean;
  info: LineInfo;
}

export type Processor = (req: { lines: string[]; language: string | null; romanize: boolean; translateTo: string | null }) => Promise<Processed>;
/**
 * The AI translation server, through the background. null translated: none for this song
 * (Google's stays); `retry`: none for now (the server was busy or unreachable), ask again later.
 */
export type AiProcessor = (req: { lines: string[]; language: string | null; target: string }) => Promise<{ translated: (string | null)[] | null; retry?: boolean }>;

export const MAX_SONGS = 60;
/** A failed translation, or a stopgap romanization, is asked for again after this, doubling each time. */
export const RETRY_MS = 90_000;
const MAX_RETRIES = 4;
/** A settings change brings this many of the newest songs up to date at once (the rest when they next show). */
const SETTINGS_BATCH = 3;

export function normalizeLine(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export class LineStore {
  /** Least recently used first. */
  private songs = new Map<string, Song>();
  /** Line text (own or shown) -> keys of the songs that contain it. */
  private index = new Map<string, Set<string>>();
  private listeners = new Set<() => void>();
  private settings: Settings;
  private retries = new Map<string, { n: number; timer: ReturnType<typeof setTimeout> }>();
  private stopped = false;

  constructor(private process: Processor, settings: Settings, private ai: AiProcessor | null = null) {
    this.settings = settings;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed() {
    for (const fn of this.listeners) fn();
  }

  get size() {
    return this.songs.size;
  }

  /** Registers a song's lines (from Spotify, from us, or read off the screen). */
  addSong(rawLines: string[], language: string | null = null): Song {
    const lines = rawLines.map(normalizeLine);
    const key = hash(lines.join('\n'));
    let song = this.songs.get(key);
    if (song) {
      this.touch(song);
      if (language && !song.language) song.language = language;
    } else {
      song = { key, lines, language, romanized: null, translated: {}, romanizeState: 'no', translateState: {}, ai: {}, aiState: {} };
      this.songs.set(key, song);
      this.indexSong(song);
      this.evict();
    }
    this.ensure(song);
    return song;
  }

  /**
   * A song restored line for line: `shown` is what Spotify drew (romanized), `native` the
   * same lines in the song's own script.
   */
  addRestored(shown: string[], native: string[], language: string | null): Song {
    const song = this.addSong(native, language);
    song.shown = shown.map(normalizeLine);
    this.indexSong(song);
    this.changed();
    return song;
  }

  /** The songs known, most recent last, in brief (dev kit). */
  summary() {
    return [...this.songs.values()].map((s) => ({
      key: s.key,
      language: s.language,
      script: s.script ?? null,
      lines: s.lines.length,
      first: s.lines.find((l) => /\p{L}/u.test(l)) ?? '',
      restored: !!s.shown,
      romanize: s.romanizeState,
      translate: s.translateState,
      ai: s.aiState,
      translateError: s.translateError ?? null,
    }));
  }

  /**
   * Marks a song as just seen, and brings it up to date with the settings if it isn't.
   * `onScreen`: a lyrics view shows it (not only Spotify fetching it ahead of time).
   */
  touch(song: Song, onScreen = false) {
    this.songs.delete(song.key);
    this.songs.set(song.key, song);
    if (onScreen) song.onScreen = true;
    this.ensure(song, false);
  }

  /** Stops asking for anything more (a newer copy of the script has taken over). */
  stop() {
    this.stopped = true;
    for (const r of this.retries.values()) clearTimeout(r.timer);
    this.retries.clear();
  }

  private scheduleRetry(song: Song) {
    if (this.stopped) return;
    const r = this.retries.get(song.key);
    const n = r?.n ?? 0;
    if (n >= MAX_RETRIES) return;
    clearTimeout(r?.timer);
    const timer = setTimeout(() => {
      if (this.songs.get(song.key) === song) this.ensure(song);
    }, RETRY_MS * 2 ** n);
    this.retries.set(song.key, { n: n + 1, timer });
  }

  /**
   * The song a list of lines on screen belongs to: the one sharing the most lines with it,
   * the most recently seen on a tie. null: no known song has at least half of the list's
   * lines. A list that shares only a stray line with a known song ("♪", "Oh yeah") is a song
   * we haven't seen: bound to the other one, none of its own lines would be decorated (found
   * live 2026-11-10, on the song after an extension update).
   */
  songFor(texts: string[]): Song | null {
    const score = new Map<string, number>();
    let total = 0;
    for (const t of texts) {
      const n = normalizeLine(t);
      if (!n) continue;
      total++;
      for (const key of this.index.get(n) ?? []) score.set(key, (score.get(key) ?? 0) + 1);
    }
    let best: Song | null = null;
    let bestScore = 0;
    let bestRank = -1;
    const ranks = new Map([...this.songs.keys()].map((k, i) => [k, i]));
    for (const [key, s] of score) {
      const rank = ranks.get(key) ?? -1;
      if (s > bestScore || (s === bestScore && rank > bestRank)) {
        best = this.songs.get(key) ?? null;
        bestScore = s;
        bestRank = rank;
      }
    }
    return best && bestScore * 2 >= total ? best : null;
  }

  /** A line of a song, as shown on screen. */
  resolve(song: Song, text: string): ResolvedLine | null {
    const n = normalizeLine(text);
    if (!n) return null;
    let i = song.lines.indexOf(n);
    let aliased = false;
    if (i < 0 && song.shown) {
      i = song.shown.indexOf(n);
      aliased = i >= 0;
    }
    if (i < 0) return null;
    // The romanization is ours, from the line in its own script: Spotify's (crowd-entered,
    // inconsistent, often wrong) only stands in while ours is on its way, on a copy put over
    // Spotify's lines.
    const spotifys = song.shown?.[i];
    const romanized = song.romanized?.[i] ?? (aliased && spotifys && spotifys !== song.lines[i] ? spotifys : null);
    const info: LineInfo = { romanized, translated: {} };
    for (const [lang, tr] of Object.entries(song.translated)) info.translated![lang] = tr[i] ?? null;
    // The AI's line, when there is one, over Google's (switched off: Google's again, at once).
    if (this.settings.aiTranslations) {
      for (const [lang, tr] of Object.entries(song.ai)) info.translated![lang] = tr[i] ?? info.translated![lang] ?? null;
    }
    return { song, original: song.lines[i], aliased, info };
  }

  setSettings(s: Settings) {
    this.settings = s;
    // Newest songs first: they are the ones on screen. Only a few at once: one request per
    // stored song (up to 60) is a burst Google answers by blocking; the rest follow when they show.
    for (const song of [...this.songs.values()].reverse().slice(0, SETTINGS_BATCH)) this.ensure(song);
    this.changed();
  }

  /** Whether this song still waits for what the current settings need. */
  status(song: Song | null): { pending: boolean; translateError?: string } {
    if (!song) return { pending: false };
    const want = this.wants();
    const t = want.translateTo;
    const aiShown = !!t && this.settings.aiTranslations && song.aiState[t] === 'done' && !!song.ai[t];
    const pending = (want.romanize && song.romanizeState === 'pending') || (!!t && song.translateState[t] === 'pending' && !aiShown);
    return { pending, translateError: song.translateError };
  }

  private indexSong(song: Song) {
    for (const t of [...song.lines, ...(song.shown ?? [])]) {
      if (!t) continue;
      let set = this.index.get(t);
      if (!set) this.index.set(t, (set = new Set()));
      set.add(song.key);
    }
  }

  private evict() {
    while (this.songs.size > MAX_SONGS) {
      const oldest = this.songs.values().next().value!;
      this.songs.delete(oldest.key);
      for (const t of [...oldest.lines, ...(oldest.shown ?? [])]) {
        const set = this.index.get(t);
        set?.delete(oldest.key);
        if (set && !set.size) this.index.delete(t);
      }
    }
  }

  private wants() {
    const s = this.settings;
    return {
      // Translated mode needs the romanization too: it stands in until the translation arrives.
      romanize: s.mode !== 'original' || s.allLines,
      translateTo: s.mode === 'translated' || s.allLines ? s.targetLang : null,
    };
  }

  /**
   * Asks for what the settings need and the song lacks. `retry`: also what was asked before
   * and failed (a settings change, a song seen again, the retry timer); never from `touch`,
   * which runs on every pass over the page and would ask again and again.
   */
  private ensure(song: Song, retry = true) {
    if (!song.lines.some((l) => l)) return;
    const want = this.wants();
    const romanize = want.romanize && (song.romanizeState === 'no' || (retry && (song.romanizeState === 'failed' || !!song.stopgap)));
    const had = want.translateTo ? song.translateState[want.translateTo] : undefined;
    const translateTo = want.translateTo && (had === undefined || (retry && had === 'failed')) ? want.translateTo : null;
    if (!romanize && !translateTo) {
      this.ensureAi(song, retry);
      return;
    }
    // A stopgap on screen stays while it is asked for again (no "busy" flicker).
    if (romanize && !song.stopgap) song.romanizeState = 'pending';
    if (translateTo) song.translateState[translateTo] = 'pending';
    this.changed();
    // Asked alongside Google's: the AI's translation replaces Google's whichever comes first.
    this.ensureAi(song, retry);
    this.process({ lines: song.lines, language: song.language, romanize, translateTo }).then(
      (p) => {
        song.script = p.script;
        song.translateError = p.translateError;
        if (romanize) {
          if (p.romanized || !song.stopgap) song.romanized = p.romanized;
          song.romanizeState = song.romanized ? 'done' : 'failed';
          song.stopgap = !!p.incomplete;
        }
        if (translateTo) {
          if (p.translated) {
            song.translated[translateTo] = p.translated;
            const ai = song.ai[translateTo];
            if (ai) song.ai[translateTo] = unswap(ai, p.translated, song.lines);
            song.translateState[translateTo] = 'done';
          } else song.translateState[translateTo] = 'failed'; // asked again below
        }
        if ((translateTo && !p.translated) || p.incomplete) this.scheduleRetry(song);
        else this.retries.delete(song.key);
        this.changed();
      },
      (e) => {
        if (romanize) song.romanizeState = song.romanized ? 'done' : 'failed';
        if (translateTo) song.translateState[translateTo] = 'failed';
        song.translateError = String(e?.message || e);
        this.scheduleRetry(song);
        this.changed();
      },
    );
  }

  /**
   * Asks the AI translation server for a song's translation, at the same time as Google's (the
   * background answers at once, asking nothing, for a song already in the target language).
   * Whichever arrives first shows; the AI's replaces Google's. `retry`: ask again after the
   * server was busy or unreachable (the background holds off while the server says to wait,
   * so this never hammers it).
   */
  private ensureAi(song: Song, retry: boolean) {
    const target = this.wants().translateTo;
    // Only songs on screen: a song Spotify fetched ahead of time is asked about when it shows.
    if (!this.ai || !this.settings.aiTranslations || !target || this.stopped || !song.onScreen) return;
    const had = song.aiState[target];
    if (had !== undefined && !(retry && had === 'failed')) return;
    song.aiState[target] = 'pending';
    this.ai({ lines: song.lines, language: song.language, target }).then(
      (r) => {
        // Lines swapped with their neighbour put back, against Google's when it is here (else when it comes).
        if (r.translated && r.translated.length === song.lines.length) song.ai[target] = unswap(r.translated, song.translated[target], song.lines);
        // No translation and nothing to wait for (the song needs none, the server refuses it): done.
        // Queued in the server's backlog, or the server busy: asked again when the song is seen again.
        song.aiState[target] = r.translated || !r.retry ? 'done' : 'failed';
        this.changed();
      },
      () => { song.aiState[target] = 'failed'; },
    );
  }
}
