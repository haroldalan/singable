// The word sweep: the line being sung fills in as it is sung, with a soft edge; the rest of it is
// dimmed. Drawn like the "about to change" band (decorate.ts): a mask on the line's main slot,
// animated by the browser, so nothing runs per frame. When Spotify marks a line (the moment the
// song reaches it), the line gets one animation, from its start to its end, of a single number
// (--sk-p, 0 to 1) that the mask follows row by row; its pace is even, or follows the words' own times
// as a linear() curve when the lyrics have them (Unison's). Where the rows are comes from the
// browser: a copy of the line's text, set unseen in the same font and width. Held while the
// player bar's time stands still (paused). Only the original and the romanized line sweep; a translation keeps Spotify's highlight.
import type { TimedWord } from '../shared/types';
import { sungFor } from './sweepMath';

export const SWEEP_ATTR = 'data-sk-sweep';
/** Lyrics read best a little before they're heard (Better Lyrics found the same). */
const LEAD_MS = 130;
/** The soft edge, in px either side of the point reached. */
const FEATHER = 12;

export interface SweepLine {
  el: HTMLElement;
  /** The main line's slot: Spotify's own text ('c') or ours drawn before it ('a'). */
  slot: 'a' | 'c';
  /** The main line's text as drawn. */
  text: string;
  startMs: number;
  nextStartMs: number | null;
  /** The words of the line in the lyrics' own script, with their times (when known). */
  words?: TimedWord[];
}

/** The player bar's time (m:ss) as last seen, and when it last changed: it moves every second while the song plays. */
let shownTime = '';
let timeMovedAt = -Infinity;
/** How long the time may stand still before the song counts as paused. */
const STILL_MS = 1300;
let recheck: ReturnType<typeof setTimeout> | undefined;
/**
 * The play button's label while the time was seen moving (playing, in the page's language):
 * when it reads otherwise, the song has just been paused, without waiting for the time to stand
 * still. Learned only from the time moving, never assumed.
 */
let playingLabel: string | null = null;
/** The play button's label as last seen, and when it last changed. */
let shownLabel: string | null = null;
let labelChangedAt = -Infinity;

/** Starts the sweep on a line that has just become the one sung, or clears it (null). */
export function sweep(doc: Document, line: SweepLine | null, previous: HTMLElement | null): void {
  if (previous && previous !== line?.el) clearSweep(previous);
  if (!line || line.el.hasAttribute(SWEEP_ATTR)) return;
  const rows = layout(doc, line);
  if (!rows.length) return;
  const total = rows.reduce((n, r) => n + r.width, 0);
  const durationMs = line.words?.length
    ? Math.max(200, line.words[line.words.length - 1].endMs - line.startMs)
    : sungFor(line.text, line.nextStartMs != null ? line.nextStartMs - line.startMs : 4000);
  // Each row's mask: opaque up to the point reached (--sk-p of the way along all rows end to
  // end), then fading out; under them, the whole slot dimmed.
  const x = `var(--sk-p) * ${Math.round(total + FEATHER)}px`;
  let offset = 0;
  const imgs: string[] = [];
  const sizes: string[] = [];
  const poses: string[] = [];
  for (const r of rows) {
    imgs.push(`linear-gradient(90deg, #000 calc(${x} - ${Math.round(offset + FEATHER)}px), transparent calc(${x} - ${Math.round(offset - FEATHER)}px))`);
    sizes.push(`${Math.ceil(r.width)}px ${Math.ceil(r.height)}px`);
    poses.push(`${Math.floor(r.left)}px ${Math.round(r.top)}px`);
    offset += r.width;
  }
  // 60%: still 3:1 against Spotify's lighter backgrounds, enough for its large type (45% wasn't).
  imgs.push('linear-gradient(rgba(0, 0, 0, .6), rgba(0, 0, 0, .6))');
  sizes.push('100% 100%');
  poses.push('0 0');
  const s = line.el.style;
  s.setProperty('--sk-sweep-img', imgs.join(', '));
  s.setProperty('--sk-sweep-size', sizes.join(', '));
  s.setProperty('--sk-sweep-pos', poses.join(', '));
  s.setProperty('--sk-sweep-ms', `${Math.round(durationMs)}ms`);
  s.setProperty('--sk-sweep-ease', easing(line, durationMs));
  s.setProperty('--sk-sweep-delay', `${-LEAD_MS}ms`);
  line.el.setAttribute(SWEEP_ATTR, line.slot);
}

/**
 * Holds the sweep while the song is paused: the play button no longer reads as it did while the
 * time moved, or the player bar's time hasn't moved for STILL_MS (Spotify says nothing else that
 * works in every language; its media session stays "none").
 * Called on every pass, so the time is watched whatever the lyrics view shows; while a line is
 * swept, looked at again until it ends.
 */
export function pauseSweep(doc: Document, el: HTMLElement | null): void {
  clearTimeout(recheck);
  const time = doc.querySelector('[data-testid="playback-position"]')?.textContent ?? '';
  const now = performance.now();
  const label = doc.querySelector('[data-testid="control-button-playpause"]')?.getAttribute('aria-label') ?? null;
  if (label !== shownLabel) {
    shownLabel = label;
    labelChangedAt = now;
  }
  if (time !== shownTime) {
    // The first look tells nothing about moving.
    if (shownTime) {
      timeMovedAt = now;
      // Learned while the button has held still: on a pause, Spotify sets the time once more
      // (to where it stopped) just as the button changes, which is no sign of playing.
      if (now - labelChangedAt >= 1500) playingLabel = label;
    }
    shownTime = time;
  }
  if (!el?.isConnected || !el.hasAttribute(SWEEP_ATTR)) return;
  // The button, once its playing label is known (at once, both ways); until then, the time.
  const paused = playingLabel != null ? label !== playingLabel : now - timeMovedAt >= STILL_MS;
  el.toggleAttribute('data-sk-paused', paused);
  recheck = setTimeout(() => pauseSweep(doc, el), 400);
}

/** What the pause watch knows (dev kit). */
export const pauseState = () => ({ shownTime, sinceMovedMs: Math.round(performance.now() - timeMovedAt), playingLabel });

export function clearSweep(el: HTMLElement): void {
  el.removeAttribute(SWEEP_ATTR);
  el.removeAttribute('data-sk-paused');
  for (const p of ['img', 'size', 'pos', 'ms', 'ease', 'delay']) el.style.removeProperty(`--sk-sweep-${p}`);
}

/**
 * The pace: even ("linear"), or a linear() curve through each word's start and end, the share of
 * the line's text reached at each (its words found in order in `text`; romanized text, whose
 * words don't match the original's, follows the same shares).
 */
function easing(line: SweepLine, durationMs: number): string {
  const words = line.words;
  if (!words?.length) return 'linear';
  const chars = words.reduce((n, w) => n + w.text.trim().length, 0) || 1;
  const pts: string[] = ['0 0%'];
  let done = 0;
  for (const w of words) {
    const at = (ms: number) => Math.min(100, Math.max(0, ((ms - line.startMs) / durationMs) * 100)).toFixed(1);
    pts.push(`${(done / chars).toFixed(3)} ${at(w.startMs)}%`);
    done += w.text.trim().length;
    pts.push(`${(done / chars).toFixed(3)} ${at(w.endMs)}%`);
  }
  pts.push('1 100%');
  return `linear(${pts.join(', ')})`;
}

/**
 * The rows of the main line as drawn: a copy of its text set, unseen, in the slot's font,
 * width and alignment, read back by the browser (each row's place within the slot).
 */
function layout(doc: Document, line: SweepLine): { left: number; top: number; width: number; height: number }[] {
  const slot = line.slot === 'c' ? (line.el.firstElementChild as HTMLElement | null) : line.el;
  if (!slot) return [];
  const st = line.slot === 'c' ? getComputedStyle(slot) : getComputedStyle(line.el, '::before');
  // Beside the line, in Spotify's view (on its body, a copy isn't laid out at all), transparent,
  // and gone again before anything is drawn.
  const copy = doc.createElement('div');
  Object.assign(copy.style, {
    position: 'absolute', left: '0', top: '0', opacity: '0', pointerEvents: 'none',
    width: `${slot.clientWidth}px`, font: st.font, letterSpacing: st.letterSpacing, lineHeight: st.lineHeight,
    whiteSpace: st.whiteSpace, textAlign: st.textAlign, direction: st.direction, textTransform: st.textTransform,
  });
  copy.textContent = line.text;
  (line.el.parentElement ?? doc.body).append(copy);
  try {
    const box = copy.getBoundingClientRect();
    const range = doc.createRange();
    range.selectNodeContents(copy);
    // One box per row of text (the browser's own wrapping).
    return [...range.getClientRects()]
      .filter((r) => r.width > 0)
      .map((r) => ({ left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height }));
  } finally {
    copy.remove();
  }
}
