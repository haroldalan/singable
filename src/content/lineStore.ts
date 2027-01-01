// /home/zaya/Downloads/singable/src/content/lineStore.ts
// The songs whose lyrics we have seen, with their processed versions. Results belong to
// their song: a lyrics list on screen is matched to the song it shares the most lines with
// (View), and decorated from that song only, so an identical line in another song (a
// kanji line in a Chinese and a Japanese song, "Tera" in two Hindi songs) never borrows
// the wrong romanization or restored script.
import type { Processed, Settings } from '../shared/types';
import { hash } from '../shared/hash';
import { unswap } from '../shared/align';
import { normalizeLine } from '../shared/fingerprint';
import { songScript } from '../shared/scripts';
import { hasTranslit } from '../shared/languages';
import { englishShare } from '../shared/english';

export { normalizeLine };

// Restored songs' English words. A song restored from Spotify's English-letter lines to its
// own script keeps Spotify's line for each of ours. English words in it were written in the
// song's script by the lyrics source, and romanizing them back gives a sound-spelling of
// them ("bebi", "lav", "oy", "paays", "singin"). Where our word and Spotify's line up and
// Spotify's is English, and ours sounds like it, Spotify's word is shown. Spotify's spelling
// of the song's own words is never taken: a word that differs from ours only in vowel length
// ("bad" for baad, "natu" for naatu) is ours, and so is one that isn't English.

/** A word written the English way: a common English word (or its plural, -ing or -ed form), or English spelling ("trippy", "white", "night"). */
function looksEnglish(word: string): boolean {
  const w = word.toLowerCase().replace(/['’]s$/, '');
  if (w.length < 2 && w !== 'i') return false;
  const forms = [w, w.replace(/s$/, ''), w.replace(/ies$/, 'y'), w.replace(/(ing|ed)$/, ''), w.replace(/(ing|ed)$/, 'e')];
  return forms.some((x) => x.length > 0 && (englishShare(x) === 1 || /[^aeiouy]y$|ing$|ck|wh|ea|tion|ght/.test(x)));
}

/** A word's consonants, roughly as heard: voicing, h and vowels ignored ("baby" and "bebi" are both "pp" -> "p"). */
function skeleton(word: string): string {
  return word
    .toLowerCase()
    .replace(/ph/g, 'f').replace(/ck|q/g, 'k').replace(/x/g, 'ks').replace(/ch/g, 'j').replace(/c/g, 'k')
    .replace(/w/g, 'v').replace(/z/g, 's').replace(/b/g, 'p').replace(/d/g, 't').replace(/g/g, 'k')
    .replace(/[^bcdfgjklmnpqrstvxz]/g, '')
    .replace(/(.)\1+/g, '$1');
}

function within1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

/** Whether `ours` (romanized from the song's script) is a sound-spelling of `theirs`. */
function soundsLike(ours: string, theirs: string): boolean {
  const o = skeleton(ours);
  // A w at the start is an o or u in Tamil and Telugu letters ("oy" for why, "oyttu" for white).
  const ts = [skeleton(theirs), ...(/^w/i.test(theirs) && /^[aeiou]/i.test(ours) ? [skeleton(theirs.slice(1))] : [])];
  return ts.some((t) => {
    if (!o && !t) return [...ours.toLowerCase()].some((c) => theirs.toLowerCase().includes(c));
    if (o === t) return true;
    return Math.min(o.length, t.length) >= 3 && within1(o, t);
  });
}

/** The same word, but for vowel length or a doubled letter ("baad" and "bad", "naatu" and "natu"). */
function sameButLength(a: string, b: string): boolean {
  const c = (w: string) => w.toLowerCase().replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/(.)\1+/g, '$1');
  return c(a) === c(b);
}

const core = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

const merged = new Map<string, string>();

/**
 * Our romanized line with English words taken from Spotify's line where they line up word
 * for word (in order; a word either side may be missing) and ours is a sound-spelling of them.
 */
export function withSpotifysEnglish(ours: string, spotifys: string): string {
  // Every line is resolved on every pass over the page (about once a second): worked out once.
  const key = `${ours}\n${spotifys}`;
  let done = merged.get(key);
  if (done === undefined) {
    done = mergeEnglish(ours, spotifys);
    if (merged.size >= 1000) merged.delete(merged.keys().next().value!);
    merged.set(key, done);
  }
  return done;
}

function mergeEnglish(ours: string, spotifys: string): string {
  const parts = ours.split(/(\s+)/);
  const mine = parts.map((p, k) => ({ k, w: core(p) })).filter((x) => x.w);
  const theirs = spotifys.split(/\s+/).map(core).filter(Boolean);
  if (!mine.length || !theirs.some(looksEnglish)) return ours;
  const take = (m: string, t: string) => looksEnglish(t) && m.toLowerCase() !== t.toLowerCase() && !sameButLength(m, t) && soundsLike(m, t);
  // The longest run of pairs in order (a word may be missing on either side), counting the
  // words spelled the same and the English words ours sounds like.
  const pair = (m: string, t: string) => m.toLowerCase() === t.toLowerCase() || sameButLength(m, t) || take(m, t);
  const n = mine.length;
  const q = theirs.length;
  const best: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(q + 1).fill(0));
  for (let a = n - 1; a >= 0; a--) {
    for (let b = q - 1; b >= 0; b--) {
      best[a][b] = Math.max(best[a + 1][b], best[a][b + 1], pair(mine[a].w, theirs[b]) ? best[a + 1][b + 1] + 1 : 0);
    }
  }
  let a = 0;
  let b = 0;
  const out = [...parts];
  while (a < n && b < q) {
    if (pair(mine[a].w, theirs[b]) && best[a][b] === best[a + 1][b + 1] + 1) {
      if (take(mine[a].w, theirs[b])) out[mine[a].k] = parts[mine[a].k].replace(mine[a].w, theirs[b]);
      a++;
      b++;
    } else if (best[a + 1][b] >= best[a][b + 1]) a++;
    else b++;
  }
  return out.join('');
}

export interface LineInfo {
  romanized?: string | null;
  /** By target language. */
  translated?: Record<string, string | null>;
  /** Those translations in Latin letters, by language. */
  translit?: Record<string, string | null>;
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
  /** Transliterations by language, keyed by the translated line (Google's or the AI's). */
  translit?: Record<string, Map<string, string | null>>;
  translitState?: Record<string, 'pending' | 'failed'>;
  aiState: Record<string, State>;
  /** Lines with words the AI gave nothing for, by target language (unknown: taken as some). */
  aiGaps: Record<string, number>;
  /**
   * The AI's translation arrived while Google's was being read (by target language): lines
   * before this index keep Google's, so nothing already sung, or being sung, changes under
   * the listener. Lines still to come take the AI's.
   */
  aiFrom?: Record<string, number>;
  /**
   * How far into the song the listener is: the place of the line being sung in the lyrics view,
   * as it last saw it (undefined: unknown). A line sung twice resolves to its first place in
   * `lines`, so a chorus already sung keeps Google's words when it comes round again: the same
   * line reads the same all through the song.
   */
  sung?: number;
  /** The server was asked whether it already has this song, by target language. */
  aiLooked: Record<string, true>;
  /** That question is out, and what to ask Google waits for its answer (briefly). */
  deciding?: boolean;
  translateError?: string;
  script?: string | null;
  /** The romanization is a stopgap (Google unreachable, a kanji unread): asked for again later. */
  stopgap?: boolean;
  /** Shown in a lyrics view at least once (Spotify fetches the next song's lyrics ahead of time). */
  onScreen?: boolean;
  /**
   * Romanized lines whose original script is still being looked for: nothing is asked for
   * them meanwhile (see LineStore.addSong).
   */
  held?: boolean;
  /** The original script arrived and took these lines' place: nothing is ever asked for them. */
  replaced?: boolean;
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
export type AiProcessor = (req: { lines: string[]; language: string | null; target: string }) => Promise<{ translated: (string | null)[] | null; gaps?: number; retry?: boolean }>;
/**
 * Whether the AI translation server already has a song (asked by fingerprint, through the
 * background): its translation, or null. Never starts a translation.
 */
export type AiLookup = (req: { lines: string[]; language: string | null; target: string }) => Promise<{ translated: (string | null)[] | null; gaps?: number }>;

export const MAX_SONGS = 60;
/** A failed translation, or a stopgap romanization, is asked for again after this, doubling each time. */
export const RETRY_MS = 90_000;
const MAX_RETRIES = 4;
/** A settings change brings this many of the newest songs up to date at once (the rest when they next show). */
const SETTINGS_BATCH = 3;
/**
 * How long Google's request waits for the server to say whether it has the song. Usually
 * under 0.1 s; past this Google is asked as before, and the server's answer, when it comes,
 * still takes over on screen.
 */
export const LOOKUP_WAIT_MS = 500;
/**
 * How long romanized lines wait for the search for their original script before they are
 * translated as they are: as long as the page itself waits for a song fetched ahead of time
 * (hook.ts nativeAheadMs). A search that never answers doesn't leave a song untranslated.
 */
export const HOLD_MS = 12_000;
/**
 * Scripts whose AI translations are still checked against Google's: the AI sometimes returns
 * two neighbouring lines swapped in Korean and Japanese (shared/align.ts puts them back,
 * judged against Google's line-by-line translation), so Google is asked for these songs
 * even when the server has them.
 */
/** Lines after the one being sung that keep Google's words when the AI's arrives: the one read ahead. */
const KEEP_AHEAD = 1;
const CHECKED_AGAINST_GOOGLE = new Set(['Kore', 'Jpan']);

export class LineStore {
  /** Least recently used first. */
  private songs = new Map<string, Song>();
  /** Line text (own or shown) -> keys of the songs that contain it. */
  private index = new Map<string, Set<string>>();
  private listeners = new Set<() => void>();
  private settings: Settings;
  private retries = new Map<string, { n: number; timer: ReturnType<typeof setTimeout> }>();
  private stopped = false;

  constructor(private process: Processor, settings: Settings, private ai: AiProcessor | null = null, private lookup: AiLookup | null = null) {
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

  /**
   * Registers a song's lines (from Spotify, from us, or read off the screen).
   *
   * `original`: these are Spotify's romanized lines, drawn because the search for the song's
   * original script hadn't answered in time, and that search is still on. Nothing is asked
   * for them until it answers: translating them now would be thrown away a moment later
   * (the lines in their own script are translated instead, and far better), and would have
   * the AI guess at a romanization for everyone who plays the song. Resolves true when the
   * original script took their place (addRestored), false when it didn't: then, or after
   * HOLD_MS, the lines are translated as they are.
   */
  addSong(rawLines: string[], language: string | null = null, original?: Promise<boolean>): Song {
    const lines = rawLines.map(normalizeLine);
    const key = hash(lines.join('\n'));
    let song = this.songs.get(key);
    if (song) {
      this.touch(song);
      if (language && !song.language) song.language = language;
    } else {
      song = { key, lines, language, romanized: null, translated: {}, romanizeState: 'no', translateState: {}, ai: {}, aiState: {}, aiGaps: {}, aiLooked: {} };
      this.songs.set(key, song);
      this.indexSong(song);
      this.evict();
      if (original) this.hold(song, original);
    }
    this.ensure(song);
    return song;
  }

  private hold(song: Song, original: Promise<boolean>) {
    song.held = true;
    const release = (replaced: boolean) => {
      if (!song.held) return;
      clearTimeout(timer);
      song.held = false;
      song.replaced = replaced;
      if (!replaced && !this.stopped && this.songs.get(song.key) === song) this.ensure(song);
      this.changed();
    };
    const timer = setTimeout(() => release(false), HOLD_MS);
    original.then((replaced) => release(replaced === true), () => release(false));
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
      held: !!s.held,
      replaced: !!s.replaced,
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

  /**
   * The song the lyrics view shows, and the place of the line being sung in it (null: can't
   * be told). Lines kept in Google's words (aiFrom) take the AI's again once they
   * are ahead of the listener (a song played again, or sought back to the start), and another
   * song shown lets the last one have the AI's throughout next time. A view showing no lyrics
   * (null) changes nothing: another view (the mini player's) may be showing the song.
   */
  playing(song: Song | null, line: number | null) {
    // A view with no lyrics (the main window's while the mini player shows them) says nothing
    // about the song being sung: it used to clear it, and an AI translation arriving then
    // rewrote lines the mini player had already sung (2026-12-11).
    if (!song) return;
    for (const other of this.songs.values()) {
      if (other === song || other.sung === undefined) continue;
      delete other.sung;
      delete other.aiFrom;
    }
    if (line === null) return;
    song.sung = line;
    let changed = false;
    for (const [lang, from] of Object.entries(song.aiFrom ?? {})) {
      if (from > line + KEEP_AHEAD + 1) {
        song.aiFrom![lang] = line + KEEP_AHEAD + 1;
        changed = true;
      }
    }
    if (changed) this.changed();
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
    // A tie goes to the song that holds the other whole: the full song over a few of its lines
    // read off Spotify's small lyrics card before the full song was known (the card showed its
    // own, out-of-context translation of a line, a user test found, 2026-11-27); otherwise to
    // the one used last.
    const holds = (a: Song, b: Song) => a.lines.length > b.lines.length && b.lines.every((l) => !l || this.index.get(l)?.has(a.key));
    for (const [key, s] of score) {
      const rank = ranks.get(key) ?? -1;
      const song = this.songs.get(key);
      if (!song) continue;
      const wins = s > bestScore || (s === bestScore && (best && holds(song, best) ? true : best && holds(best, song) ? false : rank > bestRank));
      if (wins) {
        best = song;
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
    // Its English words, though, are Spotify's: the source wrote them in the song's script
    // ("ஒய்" for why, "बेबी" for baby), and they come back from it mangled ("oy", "bebi").
    const ours = song.romanized?.[i];
    const romanized = (ours && spotifys ? withSpotifysEnglish(ours, spotifys) : ours) ??
      (aliased && spotifys && spotifys !== song.lines[i] ? spotifys : null);
    const info: LineInfo = { romanized, translated: {} };
    for (const [lang, tr] of Object.entries(song.translated)) info.translated![lang] = tr[i] ?? null;
    // The AI's line, when there is one, over Google's (switched off: Google's again, at once).
    if (this.settings.aiTranslations) {
      for (const [lang, tr] of Object.entries(song.ai)) {
        if (i < (song.aiFrom?.[lang] ?? 0)) continue;
        info.translated![lang] = tr[i] ?? info.translated![lang] ?? null;
      }
    }
    for (const [lang, tr] of Object.entries(info.translated!)) {
      const latin = tr ? song.translit?.[lang]?.get(tr) : null;
      if (latin) (info.translit ??= {})[lang] = latin;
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

  /**
   * Where a song stands against what the current settings show, for everything on the page
   * that says so (the lines, the switcher, the caption). One of three, never two at once:
   * something is on its way (`romanizing`, `translating`), or the translation can't be had
   * (`translateError`), or there is nothing to say.
   * - `translating`: no translation of the song is on screen yet and one has been asked for,
   *   from the server (does it have the song?), Google or the AI. Not while the AI's version
   *   is on its way to replace Google's: a translation is on screen then.
   * - `translateError`: only when nothing is on screen and nothing is on its way (a failed
   *   attempt being made again is `translating`).
   */
  status(song: Song | null): { pending: boolean; romanizing: boolean; translating: boolean; translateError?: string } {
    if (!song) return { pending: false, romanizing: false, translating: false };
    const want = this.wants();
    const t = want.translateTo;
    const aiOn = this.settings.aiTranslations;
    const shown = !!t && (!!song.translated[t] || (aiOn && song.aiState[t] === 'done' && !!song.ai[t]));
    // Held for its original script: its translation is on its way all the same, by another road.
    const translating = !!t && !shown && (song.translateState[t] === 'pending' || !!song.deciding || !!song.held || (aiOn && song.aiState[t] === 'pending'));
    const romanizing = want.romanize && song.romanizeState === 'pending';
    const failed = !!t && !shown && !translating && song.translateState[t] === 'failed';
    return { pending: romanizing || translating, romanizing, translating, ...(failed && song.translateError ? { translateError: song.translateError } : {}) };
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
   * Brings a song up to date with the settings. When a translation is wanted and the AI
   * translation server may already have the song, it is asked first (by fingerprint, as the
   * lyrics load): a song it has needs no translation from Google at all. `retry`: also what
   * was asked before and failed (see ask).
   */
  private ensure(song: Song, retry = true) {
    if (!song.lines.some((l) => l)) return;
    if (song.deciding || song.held || song.replaced) return;
    const target = this.wants().translateTo;
    if (!target || !this.lookup || !this.settings.aiTranslations || this.stopped || song.aiLooked[target] || song.ai[target]) {
      this.ask(song, retry);
      return;
    }
    song.aiLooked[target] = true;
    song.deciding = true;
    const answer = this.lookup({ lines: song.lines, language: song.language, target }).then(
      (r) => {
        if (r.translated && r.translated.length === song.lines.length) this.gotAi(song, target, r.translated, r.gaps);
      },
      () => {},
    );
    void Promise.race([answer, new Promise((r) => setTimeout(r, LOOKUP_WAIT_MS))]).then(() => {
      song.deciding = false;
      if (!this.stopped && this.songs.get(song.key) === song) this.ask(song, retry);
    });
  }

  /** The AI's translation of a song has arrived (from a lookup, or asked for on screen). */
  private gotAi(song: Song, target: string, translated: (string | null)[], gaps?: number) {
    // Google's is on screen and being sung along to: the lines sung so far, the one being sung
    // and the next keep Google's (swapped as they're read, without a cue, the auditor found
    // the text rewriting itself 2026-11-26). Not sung yet, or not shown: the AI's throughout.
    const shown = this.wants().translateTo === target && song.onScreen && song.translated[target]?.some((t) => t);
    if (shown && song.sung !== undefined) (song.aiFrom ??= {})[target] = song.sung + KEEP_AHEAD + 1;
    // Lines swapped with their neighbour put back, against Google's when it is here (else when it comes).
    song.ai[target] = unswap(translated, song.translated[target], song.lines);
    if (gaps === undefined) delete song.aiGaps[target];
    else song.aiGaps[target] = gaps;
    song.aiState[target] = 'done';
    this.changed();
    this.askTranslit(song, false);
  }

  /**
   * Whether the AI's translation of a song stands on its own, so Google needn't be asked: it
   * is here, it is shown (AI translations are on), it has a translation for every line with
   * words, and the song isn't in a script whose AI translations are checked against Google's.
   */
  private covered(song: Song, target: string): boolean {
    if (!this.settings.aiTranslations || !song.ai[target] || song.aiGaps[target] !== 0) return false;
    return !CHECKED_AGAINST_GOOGLE.has(song.script ?? songScript(song.lines, song.language));
  }

  /**
   * Asks for what the settings need and the song lacks. `retry`: also what was asked before
   * and failed (a settings change, a song seen again, the retry timer); never from `touch`,
   * which runs on every pass over the page and would ask again and again.
   */
  private ask(song: Song, retry = true) {
    this.askExtras(song, retry);
    this.askTranslit(song, retry);
    const want = this.wants();
    const romanize = want.romanize && (song.romanizeState === 'no' || (retry && (song.romanizeState === 'failed' || !!song.stopgap)));
    const had = want.translateTo ? song.translateState[want.translateTo] : undefined;
    // Google's translation: not when the AI's covers the song (asked for after all if AI
    // translations are switched off, or the song turns out to need it).
    const translateTo = want.translateTo && !this.covered(song, want.translateTo) && (had === undefined || (retry && had === 'failed')) ? want.translateTo : null;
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
        this.askTranslit(song, false);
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
   * The further languages, from Google, one request at a time (a burst gets Google to block).
   * Only for songs on screen.
   */
  private askExtras(song: Song, retry: boolean) {
    const want = this.wants();
    if (!want.translateTo || this.stopped || !song.onScreen) return;
    const extras = this.settings.extraLangs.filter((l) => l !== want.translateTo);
    if (extras.some((l) => song.translateState[l] === 'pending')) return;
    const lang = extras.find((l) => song.translateState[l] === undefined || (retry && song.translateState[l] === 'failed'));
    if (!lang) return;
    song.translateState[lang] = 'pending';
    const failed = () => {
      song.translateState[lang] = 'failed';
      this.scheduleRetry(song);
    };
    this.process({ lines: song.lines, language: song.language, romanize: false, translateTo: lang }).then(
      (p) => {
        if (p.translated) song.translated[lang] = p.translated;
        if (p.translateError) failed();
        else song.translateState[lang] = 'done';
        this.changed();
        this.askTranslit(song, false);
        this.askExtras(song, false);
      },
      () => {
        failed();
        this.askExtras(song, false);
      },
    );
  }

  /** Transliterates the translated lines that don't have it yet, by the lyrics' own romanizers. */
  private askTranslit(song: Song, retry: boolean) {
    const want = this.wants();
    if (!want.translateTo || this.stopped || !song.onScreen) return;
    const chosen = [want.translateTo, ...this.settings.extraLangs];
    for (const lang of this.settings.translitLangs) {
      if (!chosen.includes(lang) || !hasTranslit(lang)) continue;
      const state = (song.translitState ??= {});
      if (state[lang] === 'pending' || (state[lang] === 'failed' && !retry)) continue;
      const done = ((song.translit ??= {})[lang] ??= new Map());
      const all = [...(song.translated[lang] ?? []), ...(song.ai[lang] ?? [])];
      const missing = [...new Set(all.filter((l): l is string => !!l && !done.has(l)))];
      if (!missing.length) continue;
      state[lang] = 'pending';
      this.process({ lines: missing, language: lang, romanize: true, translateTo: null }).then(
        (p) => {
          if (p.romanized) missing.forEach((l, i) => done.set(l, p.romanized![i] ?? null));
          if (!p.romanized || p.incomplete) state[lang] = 'failed';
          else delete state[lang];
          this.changed();
          if (!state[lang]) this.askTranslit(song, false);
        },
        () => { state[lang] = 'failed'; },
      );
    }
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
    this.changed();
    this.ai({ lines: song.lines, language: song.language, target }).then(
      (r) => {
        if (r.translated && r.translated.length === song.lines.length) {
          this.gotAi(song, target, r.translated, r.gaps);
          return;
        }
        // No translation and nothing to wait for (the song needs none, the server refuses it): done.
        // Queued in the server's backlog, or the server busy: asked again when the song is seen again.
        song.aiState[target] = r.translated || !r.retry ? 'done' : 'failed';
        this.changed();
      },
      () => {
        song.aiState[target] = 'failed';
        this.changed();
      },
    );
  }
}
