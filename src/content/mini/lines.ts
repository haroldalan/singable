// The mini player's lines: each one as the lyrics view shows it (decorate.ts decides that), and
// where the song is in them. Kept apart from the window so it can be tested without one.
import type { TimedWord } from '../../shared/types';
import type { Decoration } from '../decorate';

/** A line as the mini player draws it: its main line, and the lines beneath in their order. */
export interface MiniLine {
  main: string;
  under: string[];
  /** A line with right-to-left text in it: the direction all its parts read and align by, its main line's (as in the lyrics view). */
  dir?: 'ltr' | 'rtl';
}

/**
 * A line of the lyrics view, as its decoration draws it there: `text` is Spotify's own text
 * on the line, `d` what the extension adds to it. Mirrors the stylesheet in decorate.ts: the
 * main line first ('c' is Spotify's text, 'a' the part before it, 'b' the part after), then the
 * rest in their order (Spotify's text before 'a', but after it on an alias), a hidden Spotify
 * text left out, and a part holding several lines (a copy put over Spotify's) split into them.
 * The mini player shows the same lines as the lyrics view, in the mode chosen there.
 */
export function partsOf(text: string, d: Decoration): MiniLine {
  const dir = d.dir ? { dir: d.dir } : {};
  if (!d.big) return { main: text, under: [], ...dir };
  const slots: { key: 'a' | 'b' | 'c'; text: string | null; order: number }[] = [
    { key: 'c', text: d.hide ? null : text, order: d.alias ? 2 : 1 },
    { key: 'a', text: d.a, order: d.alias ? 1 : 2 },
    { key: 'b', text: d.b, order: 3 },
  ];
  const lines = (s: string | null) => (s ? s.split('\n').map((x) => x.trim()).filter(Boolean) : []);
  const big = slots.find((s) => s.key === d.big)!;
  const [main = text, ...rest] = lines(big.text);
  const under = [
    ...rest,
    ...slots.filter((s) => s !== big).sort((x, y) => x.order - y.order).flatMap((s) => lines(s.text)),
  ];
  return { main, under, ...dir };
}

/** The line being sung at `ms`: the last one started (by `starts`, `lead` ms early), -1 before the first. */
export function lineAt(starts: number[], ms: number, lead: number): number {
  let j = -1;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] - lead <= ms) j = i;
    else break;
  }
  return j;
}

/**
 * How much of a line has been sung at `ms`, 0 to 1, by its words' own times: each word counts
 * for its letters, and fills from its start to its end; between words the line holds still.
 * Every part of the line (main line and those beneath) fills at this pace, as in the lyrics view.
 */
export function sungShare(words: TimedWord[], ms: number): number {
  const weights = words.map((w) => Math.max(1, [...w.text.trim()].length));
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total) return 0;
  let done = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (ms >= w.endMs) done += weights[i];
    else {
      if (ms > w.startMs && w.endMs > w.startMs) done += (weights[i] * (ms - w.startMs)) / (w.endMs - w.startMs);
      break;
    }
  }
  return Math.min(1, done / total);
}

/** The letters of `text` lit at share `p`: whole characters, never half of one (combining marks stay with theirs). */
export function litLength(text: string, p: number): number {
  const chars = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  const n = Math.round(Math.max(0, Math.min(1, p)) * chars.length);
  return chars.slice(0, n).join('').length;
}

/** Which size the window is drawn at, by its own size: no setting. */
export type MiniSize = 'strip' | 'compact' | 'large';
export function sizeFor(width: number, height: number): MiniSize {
  if (height < 210) return 'strip';
  if (height >= 470 && width >= 420) return 'large';
  return 'compact';
}

/**
 * Wide: the cover, the song's name and the controls in a column on the left, the lines down the
 * rest of the window at its full height. Measured against the stack (cover row on top, controls
 * under the lines) across window sizes, with one-part and three-part lines: from 480 px wide and
 * 1.4 times as wide as tall it shows more whole lines at the same or bigger letters (three-part
 * lines: three where the stack shows one), and a real cover; narrower, its lines' column is too
 * thin. A large square-ish window keeps the stack and its bigger letters.
 */
export function isWide(size: MiniSize, width: number, height: number): boolean {
  return size !== 'strip' && width >= Math.max(480, height * 1.4);
}

/** The left column of a large wide window (px), as its CSS has it: clamp(240px, 30%, 360px). */
export const largeColumn = (width: number) => Math.min(360, Math.max(240, width * 0.3));

/**
 * The letter sizes for a window (px): the lines (every one the same size, as in Spotify's
 * lyrics view: the sung one is marked by its colour), a message's title, and the lines beneath.
 * They grow with the window, so a bigger window shows the lines bigger, not more empty space
 * (a long line in the strip may still be made smaller to fit: window.ts).
 */
export function letterSizes(size: MiniSize, width: number, height: number, wide = false): { cur: number; line: number; under: number } {
  const clamp = (lo: number, x: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, x)));
  const line = size === 'strip'
    ? clamp(16, height * 0.13, 26)
    : size === 'large'
      // Large and wide: by the lines' column (the window less its padding, the left column and the gap).
      ? clamp(24, Math.min((wide ? width - 48 - largeColumn(width) - 32 : width) * 0.055, height * 0.05), 40)
      // Wide: the lines have the whole height, and about 70% of the width.
      : wide
        ? clamp(18, Math.min(width * 0.7 * 0.05, height * 0.085), 30)
        : clamp(18, Math.min(width * 0.068, height * 0.06), 30);
  return { cur: line, line, under: Math.max(12, Math.round(line * 0.62)) };
}

/** m:ss, as Spotify writes a time. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  // An hour or more (a podcast): as Spotify writes it, 2:06:12.
  if (s >= 3600) return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What the window last saw of the song whose lines it shows (see betweenSongs). */
export interface SongSeen { key: string; ms: number; at: number; dur: number; length: number; since: number; endedUntil: number }
export const songSeen = (): SongSeen => ({ key: '', ms: 0, at: 0, dur: 0, length: 0, since: 0, endedUntil: 0 });

/**
 * Whether the lines shown belong to a song that has just ended, or been skipped (updates `seen`).
 * Meanwhile they stay as they were, so the window jumps once, to the new song's top, when the new
 * lines come, as Spotify's lyrics view does. Spotify gives the change away before the new song's
 * name, which the lines follow, in two ways (seen 2026-12-21):
 * - its bar shows the next song's length, and 0:00, 0.15 to 1.2 s before the name (over 4 s on a
 *   poor connection), sometimes before its place goes to 0:00 (Firefox). The same song from its
 *   start (repeat, Previous, a seek) keeps its length; a new length that stays 2 s while the song
 *   plays on past 15 s is the song's own, corrected;
 * - at a song's end the song's clock goes back to the start before the bar changes at all. A move
 *   of the listener's own from here (`ownMove`) is not that; the same song again (on repeat) goes
 *   back to its top after 2 s.
 */
export function betweenSongs(seen: SongSeen, key: string, posMs: number, durationMs: number | null, now: number, ownMove: boolean): boolean {
  const dur = durationMs ?? 0;
  if (key !== seen.key) { Object.assign(seen, { key, ms: posMs, at: now, dur, length: dur, since: 0, endedUntil: 0 }); return false; }
  let next = false;
  if (!seen.length) seen.length = dur;
  if (dur && dur !== seen.length) {
    if (!seen.since) seen.since = now;
    if (posMs > 15000 && now - seen.since > 2000) Object.assign(seen, { length: dur, since: 0 });
    else next = true;
  } else seen.since = 0;
  if (seen.endedUntil && now > seen.endedUntil) seen.endedUntil = 0;
  if (!seen.endedUntil && !ownMove && now - seen.at < 1500 && seen.dur && seen.ms > seen.dur - 3000 && posMs < 3000) seen.endedUntil = now + 2000;
  Object.assign(seen, { ms: posMs, at: now, dur });
  return next || seen.endedUntil > 0;
}
