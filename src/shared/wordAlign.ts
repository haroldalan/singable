// Word timing from another copy of the same song's lyrics, laid onto the lines Singable
// shows (Spotify's, most often). The two copies may break the song into lines differently,
// write a word differently or leave a word out, so they are lined up letter by letter, in
// order, over the whole song: each shown letter takes the time of the letter it lines up
// with. A line gets times only when most of its letters found theirs; any other line isn't
// swept.
import type { TimedWord } from './types';

export interface TimedLine { startMs: number; text: string }

export interface Aligned {
  /** Per shown line, its words with their times, on the shown lines' clock; null: not timed. */
  words: (TimedWord[] | null)[];
  /** How far the other copy's clock is ahead of the shown one, in ms. */
  offsetMs: number;
}

/** A line needs this share of its letters lined up to take their times... */
export const MIN_SHARE = 0.6;
/**
 * ...lined up in runs this long on average: in another song's copy, letters line up one or
 * two at a time, scattered (measured on 14 songs: 13 a run in the middle for the right copy,
 * 1.25 for the wrong one).
 */
const MIN_RUN = 3;
/** And the song needs this share of its lines timed, or none is: a copy of another song. */
const MIN_LINES = 0.5;
/** A letter lines up only with one sung within this long of its line (ms). */
const BAND_MS = 2500;
/** Above this many letter pairs, the songs aren't lined up (a long song, too slow to try). */
const MAX_CELLS = 9_000_000;

/** A letter as compared: width and case folded, katakana as hiragana. */
function fold(ch: string): string {
  const c = ch.normalize('NFKC').toLowerCase();
  const code = c.codePointAt(0)!;
  return code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : c;
}

/** The letters and digits of a text, with where each is in it and whether it starts a word. */
function letters(text: string): { ch: string; at: number; start: boolean }[] {
  const out: { ch: string; at: number; start: boolean }[] = [];
  let at = 0;
  let inWord = false;
  for (const ch of text) {
    const letter = /[\p{L}\p{N}]/u.test(ch);
    if (letter) [...fold(ch)].forEach((f, k) => out.push({ ch: f, at, start: !inWord && k === 0 }));
    inWord = letter;
    at += ch.length;
  }
  return out;
}

const key = (text: string) => letters(text).map((l) => l.ch).join('');

/**
 * How far `source`'s clock runs ahead of the shown one: the middle of the differences between
 * lines that read the same in both (the nearest in time of each), 0 with fewer than three.
 */
function offsetOf(shown: TimedLine[], source: TimedLine[]): number {
  const byText = new Map<string, number[]>();
  for (const l of source) {
    const k = key(l.text);
    if (k) byText.set(k, [...(byText.get(k) ?? []), l.startMs]);
  }
  const diffs: number[] = [];
  for (const l of shown) {
    const starts = byText.get(key(l.text));
    if (!starts) continue;
    const near = starts.reduce((a, b) => (Math.abs(b - l.startMs) < Math.abs(a - l.startMs) ? b : a));
    if (Math.abs(near - l.startMs) < 5000) diffs.push(near - l.startMs);
  }
  if (diffs.length < 3) return 0;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

/**
 * Lays `source`'s word times onto `shown` (see the top of this file), on the shown lines' clock;
 * `ownClock`: the source's own times kept (its clock difference used only to line the two up).
 */
export function alignWords(shown: TimedLine[], source: { lines: TimedLine[]; words: TimedWord[][] }, ownClock = false): Aligned {
  const none: Aligned = { words: shown.map(() => null), offsetMs: 0 };
  const offsetMs = offsetOf(shown, source.lines);

  // The source's letters, each with its time (a word's time shared over its letters), its
  // word, and whether it starts a word of the line (a timed word may be a syllable: the line's
  // text says where its words start).
  const src: { ch: string; s: number; e: number; w: number; start: boolean }[] = [];
  let w = 0;
  source.words.forEach((line, li) => {
    const said = letters(source.lines[li]?.text ?? '');
    let k0 = 0;
    for (const word of line) {
      const ls = letters(word.text);
      const span = Math.max(0, word.endMs - word.startMs);
      ls.forEach((l, k) => {
        while (k0 < said.length && said[k0].ch !== l.ch) k0++;
        const start = k0 < said.length ? said[k0++].start : k === 0;
        src.push({
          ch: l.ch,
          s: word.startMs - offsetMs + (span * k) / ls.length,
          e: word.startMs - offsetMs + (span * (k + 1)) / ls.length,
          w,
          start,
        });
      });
      w++;
    }
  });
  // The shown letters, each with the time window of its line.
  const own: { ch: string; line: number; at: number; start: boolean; lo: number; hi: number }[] = [];
  shown.forEach((l, i) => {
    const next = shown[i + 1]?.startMs ?? l.startMs + 10_000;
    for (const x of letters(l.text)) own.push({ ch: x.ch, line: i, at: x.at, start: x.start, lo: l.startMs - BAND_MS, hi: Math.max(next, l.startMs) + BAND_MS });
  });
  const n = own.length;
  const m = src.length;
  if (!n || !m || n * m > MAX_CELLS) return none;

  // The letters the two have in common, in order (each pair within its line's time), scored so
  // that runs count: a pair right after a pair scores 2, a run starting at the start of a word
  // in both 2, any other 1. Plain "most letters in common" lets a word borrow letters from the
  // next one ("silver rise": the "r" of "rise"; "paper silver moon": the "er" of "paper").
  // Two scores per cell: the best ending in a pair (p), and the best ending otherwise (q).
  const width = m + 1;
  const fromP = new Uint8Array((n + 1) * width); // the pair at (i, j) follows: 1 a pair, 0 not
  const fromQ = new Uint8Array((n + 1) * width); // q at (i, j) is: 0 p / 1 q above, 2 p / 3 q left
  const NONE = -1 << 30;
  let pPrev = new Int32Array(width).fill(NONE);
  let qPrev = new Int32Array(width);
  let pCur = new Int32Array(width);
  let qCur = new Int32Array(width);
  for (let i = 1; i <= n; i++) {
    const a = own[i - 1];
    pCur[0] = NONE;
    qCur[0] = 0;
    for (let j = 1; j <= m; j++) {
      const b = src[j - 1];
      const at = i * width + j;
      if (a.ch === b.ch && b.s >= a.lo && b.s <= a.hi) {
        const run = pPrev[j - 1] + 2;
        const fresh = qPrev[j - 1] + (a.start && b.start ? 2 : 1);
        if (run >= fresh) { pCur[j] = run; fromP[at] = 1; } else { pCur[j] = fresh; fromP[at] = 0; }
      } else pCur[j] = NONE;
      // Skipping: a shown letter (above) before a source one (left), so on a tie the pair goes
      // to the earlier shown letter.
      let best = pPrev[j]; let d = 0;
      if (qPrev[j] > best) { best = qPrev[j]; d = 1; }
      if (pCur[j - 1] > best) { best = pCur[j - 1]; d = 2; }
      if (qCur[j - 1] > best) { best = qCur[j - 1]; d = 3; }
      qCur[j] = best;
      fromQ[at] = d;
    }
    [pPrev, pCur] = [pCur, pPrev];
    [qPrev, qCur] = [qCur, qPrev];
  }
  const partner = new Int32Array(n).fill(-1);
  let inPair = pPrev[m] > qPrev[m];
  for (let i = n, j = m; i > 0 && j > 0;) {
    const at = i * width + j;
    if (inPair) { partner[i - 1] = j - 1; inPair = fromP[at] === 1; i--; j--; continue; }
    const d = fromQ[at];
    inPair = d === 0 || d === 2;
    if (d < 2) i--; else j--;
  }

  const words: (TimedWord[] | null)[] = shown.map(() => null);
  let i0 = 0;
  let sung = 0;
  for (let line = 0; line < shown.length; line++) {
    let i1 = i0;
    while (i1 < n && own[i1].line === line) i1++;
    const ps = [...partner.slice(i0, i1)];
    if (ps.length) sung++;
    // Runs of letters lined up with letters next to each other in the source.
    const found = ps.filter((p) => p >= 0).length;
    const runs = ps.filter((p, k) => p >= 0 && !(k > 0 && ps[k - 1] === p - 1)).length;
    if (found && found / runs >= MIN_RUN) words[line] = timedLine(shown[line].text, own.slice(i0, i1), ps.map((p) => (p < 0 ? null : src[p])));
    i0 = i1;
  }
  if (words.filter(Boolean).length < sung * MIN_LINES) return none;
  return ownClock && offsetMs ? { words: words.map((w) => w && w.map((x) => ({ ...x, startMs: x.startMs + offsetMs, endMs: x.endMs + offsetMs }))), offsetMs } : { words, offsetMs };
}

/**
 * A shown line's words with times: its letters in runs that lined up with the same source
 * word (a run's text runs to the next run, spaces and marks included), letters that didn't
 * line up given times between their neighbours'. Null when too few lined up.
 */
function timedLine(text: string, own: { at: number }[], got: ({ s: number; e: number; w: number } | null)[]): TimedWord[] | null {
  const found = got.filter(Boolean).length;
  if (!own.length || found / own.length < MIN_SHARE) return null;
  const runs: { from: number; s: number; e: number; w: number | null }[] = [];
  got.forEach((g, k) => {
    const last = runs[runs.length - 1];
    const w = g ? g.w : null;
    if (last && last.w === w) { if (g) last.e = Math.max(last.e, g.e); return; }
    runs.push({ from: k === 0 ? 0 : own[k].at, s: g ? g.s : NaN, e: g ? g.e : NaN, w });
  });
  // Unmatched runs: from the end of the run before to the start of the run after.
  runs.forEach((r, k) => {
    if (r.w != null) return;
    const before = runs.slice(0, k).reverse().find((x) => x.w != null);
    const after = runs.slice(k + 1).find((x) => x.w != null);
    r.s = before ? before.e : after!.s;
    r.e = after ? after.s : before!.e;
  });
  let floor = -Infinity;
  return runs.map((r, k) => {
    const startMs = Math.round(Math.max(r.s, floor));
    const endMs = Math.round(Math.max(r.e, startMs));
    floor = endMs;
    return { startMs, endMs, text: text.slice(r.from, runs[k + 1]?.from ?? text.length) };
  });
}
