// The word sweep: the line being sung fills in as it is sung, every part of it shown (the
// original, the romanized line, the translation) at the same pace, with a soft edge; the rest
// of it is dimmed. Drawn like the "about to change" band (decorate.ts): a mask on each part,
// animated by the browser, so nothing runs per frame. The line being sung (litLine.ts) gets one
// animation, from its start to its end, of a single number (--sk-p, 0 to 1) that each part's
// mask follows row by row, at the pace of the words' own times (a linear() curve). Only lines
// with word times sweep (Unison's, wordAlign.ts): a pace guessed from a line's length was often
// visibly wrong, and the owner preferred none to a guess (2026-11-28). Where the rows are comes
// from the browser: a copy of each part's text, set unseen in the same font and width.
//
// Timed by the song's own clock only: the media element playing it, sent by the page
// (setClock). Spotify's own signs were up to half a second off the audio either way (its
// highlighted line) or a second (its progress bar), and a sweep by them stuttered at every line
// change. Without the clock (the song playing on another device, or not played since the page
// loaded) there is no sweep, as there is none without word times.
import type { TimedWord } from '../shared/types';

export const SWEEP_ATTR = 'data-sk-sweep';
/** Lyrics read best a little before they're heard (Better Lyrics found the same). */
export const LEAD_MS = 130;
/** The soft edge, in px either side of the point reached. */
const FEATHER = 12;

export interface SweepLine {
  el: HTMLElement;
  /** The line's own text (Spotify's). */
  text: string;
  startMs: number;
  nextStartMs: number | null;
  /** The words of the line in the lyrics' own script, with their times. */
  words: TimedWord[];
}

/**
 * The parts of a line that can be shown: Spotify's own text ('c', its child element), ours drawn
 * before it ('a', the romanized line or a main line) and after it ('b', the translation, or the
 * lines beneath a main line on a copy put over Spotify's lines). Each is swept that is shown.
 */
type Slot = 'a' | 'b' | 'c';
function slotText(el: HTMLElement, slot: Slot): string | null {
  if (slot === 'c') return el.hasAttribute('data-sk-hide') ? null : (el.firstElementChild?.textContent ?? '').trim() || null;
  const t = el.getAttribute(slot === 'a' ? 'data-sk-a' : 'data-sk-b');
  // Several lines in one part (beneath a main line on a copy): no one sweep reads them in order.
  return t && !t.includes('\n') ? t : null;
}
function slotStyle(el: HTMLElement, slot: Slot): { box: HTMLElement; style: CSSStyleDeclaration } | null {
  if (slot === 'c') {
    const child = el.firstElementChild as HTMLElement | null;
    return child ? { box: child, style: getComputedStyle(child) } : null;
  }
  return { box: el, style: getComputedStyle(el, slot === 'a' ? '::before' : '::after') };
}

let recheck: ReturnType<typeof setTimeout> | undefined;

/** The media element's time as last sent (PageEvents.clock). */
let clock: { ms: number; playing: boolean; rate: number; at: number } | null = null;
/** A fill this far from the song's clock is put back on it (a seek, a resume's first moments). */
const DRIFT_MS = 60;
/** While playing, the clock is trusted this long after its last word (it sends ~4 a second). */
const CLOCK_FRESH_MS = 2000;

/**
 * Takes the song's clock; true when the fill should be put on it now (played, paused, or
 * moved: somewhere else than where it was heading).
 */
export function setClock(next: { ms: number; playing: boolean; rate: number; at: number }): boolean {
  const before = clockMs();
  const was = clock;
  clock = next;
  const moved = !was || was.playing !== next.playing || was.rate !== next.rate || before == null || Math.abs(before - next.ms) > DRIFT_MS * 2;
  // Firefox moves a media element's time in steps of about 40 ms, so a reading is up to that
  // old (never ahead): while it plays on, the freshest of the last few readings is the best.
  if (moved || !next.playing) readings = [];
  // A reading that runs ahead of this one by more than a step: the song lost time since (a
  // hiccup), and it no longer counts.
  readings = readings.filter((r) => next.at - r.at <= READINGS_MS && r.ms + (next.at - r.at) * next.rate <= next.ms + STEP_MS);
  readings.push({ ms: next.ms, at: next.at });
  return moved;
}

/** The clock's recent readings while playing on (see setClock). */
let readings: { ms: number; at: number }[] = [];
const READINGS_MS = 2500;
/** Firefox's steps are about 40 ms: a reading further ahead than this is not a step. */
const STEP_MS = 50;

/** The clock's time now, extrapolated while playing; null when it can't be trusted. */
export function clockMs(doc?: Document): number | null {
  if (!clock) return null;
  const age = Date.now() - clock.at;
  if (clock.playing) {
    if (age > CLOCK_FRESH_MS) return null;
    const now = Date.now();
    return Math.max(clock.ms + age * clock.rate, ...readings.map((r) => r.ms + (now - r.at) * clock!.rate));
  }
  // Paused here: trusted while the player bar agrees (the song may go on on another device).
  if (doc) {
    const shown = seconds(doc.querySelector('[data-testid="playback-position"]')?.textContent ?? '');
    if (Number.isFinite(shown) && Math.abs(shown - Math.floor(clock.ms / 1000)) > 1) return null;
  }
  return clock.ms;
}

/** Whether the song's clock says it is playing (moving). */
export const clockPlaying = () => !!clock?.playing;

/** Starts the sweep on a line that has just become the one sung, or clears it (null). */
export function sweep(doc: Document, line: SweepLine | null, previous: HTMLElement | null): void {
  if (previous && previous !== line?.el) clearSweep(previous);
  if (!line) return;
  const el = line.el;
  // Already sweeping: the line's look may have changed under it (the mode switched, a
  // translation arrived, the window resized): its masks are measured again, its progress kept.
  if (el.hasAttribute(SWEEP_ATTR)) {
    if (el.dataset.skSweepLook !== lookOf(el)) {
      const swept = masks(doc, el);
      if (swept.length) el.setAttribute(SWEEP_ATTR, swept.join(' '));
      else clearSweep(el);
    }
    return;
  }
  const swept = masks(doc, el);
  if (!swept.length) return;
  // One pace for every part: the words' own times.
  const durationMs = Math.max(200, line.words[line.words.length - 1].endMs - line.startMs);
  el.style.setProperty('--sk-sweep-ms', `${Math.round(durationMs)}ms`);
  el.style.setProperty('--sk-sweep-ease', easing(line, durationMs));
  // Where the song is in the line (some way in: the lyrics were reopened, the song paused
  // mid-line; or not there yet, lit a little ahead): the fill starts there.
  const at = clockMs(doc);
  const into = at == null ? 0 : Math.max(at - line.startMs, -2000);
  el.style.setProperty('--sk-sweep-delay', `${-Math.round(into + LEAD_MS)}ms`);
  el.dataset.skSweepStart = String(line.startMs);
  el.setAttribute(SWEEP_ATTR, swept.join(' '));
  // The animation starts on the next frame drawn, which a busy one (the rows just measured)
  // makes late: once it runs, it is put exactly where the song is.
  (doc.defaultView ?? window).requestAnimationFrame(() => { if (el.hasAttribute(SWEEP_ATTR)) syncToSong(doc, el); });
}

/** What the masks depend on: which parts are shown, their texts, and the line's width. */
function lookOf(el: HTMLElement): string {
  return [el.getAttribute('data-sk-big'), el.getAttribute('data-sk-a'), el.getAttribute('data-sk-b'), el.hasAttribute('data-sk-hide'), el.hasAttribute('data-sk-compact'), el.clientWidth].join('\n');
}

/** A letter of a right-to-left script (Hebrew, Arabic, Syriac, Thaana, N'Ko...). */
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;
/** A letter of any script. */
const LETTER = /\p{L}/u;

/**
 * Whether a part of the line reads right to left: set so, or (as Spotify draws lyrics, left
 * to right) its first letter is one of a right-to-left script, so the browser draws the words
 * from the right.
 */
function readsRightToLeft(el: HTMLElement, slot: Slot, text: string): boolean {
  if (slotStyle(el, slot)?.style.direction === 'rtl') return true;
  const first = [...text].find((c) => LETTER.test(c));
  return !!first && RTL_LETTER.test(first);
}

/** Lays out the mask of every part of the line shown; the parts it swept. */
function masks(doc: Document, el: HTMLElement): Slot[] {
  const swept: Slot[] = [];
  for (const slot of ['a', 'b', 'c'] as Slot[]) {
    for (const p of ['img', 'size', 'pos']) el.style.removeProperty(`--sk-sweep-${p}-${slot}`);
    const text = slotText(el, slot);
    const rows = text ? layout(doc, el, slot, text) : [];
    if (!rows.length) continue;
    // Each row's mask: opaque up to the point reached (--sk-p of the way along all the part's
    // rows end to end), then fading out; under them, the whole part dimmed. A part that reads
    // right to left (Arabic, Hebrew) fills from each row's right edge: measured from the left,
    // it filled from its last word (2026-12-11).
    const angle = readsRightToLeft(el, slot, text ?? '') ? 270 : 90;
    const total = rows.reduce((n, r) => n + r.width, 0);
    const x = `var(--sk-p) * ${Math.round(total + FEATHER)}px`;
    let offset = 0;
    const imgs: string[] = [];
    const sizes: string[] = [];
    const poses: string[] = [];
    for (const r of rows) {
      imgs.push(`linear-gradient(${angle}deg, #000 calc(${x} - ${Math.round(offset + FEATHER)}px), transparent calc(${x} - ${Math.round(offset - FEATHER)}px))`);
      sizes.push(`${Math.ceil(r.width)}px ${Math.ceil(r.height)}px`);
      poses.push(`${Math.floor(r.left)}px ${Math.round(r.top)}px`);
      offset += r.width;
    }
    // 60%: still 3:1 against Spotify's lighter backgrounds, enough for its large type (45% wasn't).
    imgs.push('linear-gradient(rgba(0, 0, 0, .6), rgba(0, 0, 0, .6))');
    sizes.push('100% 100%');
    poses.push('0 0');
    el.style.setProperty(`--sk-sweep-img-${slot}`, imgs.join(', '));
    el.style.setProperty(`--sk-sweep-size-${slot}`, sizes.join(', '));
    el.style.setProperty(`--sk-sweep-pos-${slot}`, poses.join(', '));
    swept.push(slot);
  }
  el.dataset.skSweepLook = lookOf(el);
  return swept;
}

/**
 * Puts the fill where the song's clock is: on a pause or a resume, and when the fill is more
 * than `onlyBeyondMs` from it (a seek).
 */
function syncToSong(doc: Document, el: HTMLElement, onlyBeyondMs = 0): void {
  const pos = clockMs(doc);
  const start = Number(el.dataset.skSweepStart);
  const anim = el.getAnimations?.().find((a) => (a as CSSAnimation).animationName === 'sk-sweep');
  if (pos == null || !Number.isFinite(start) || !anim?.effect) return;
  // The animation's active time is its current time less its delay.
  const delay = Number(anim.effect.getTiming().delay) || 0;
  const want = pos - start + LEAD_MS;
  const now = Number(anim.currentTime ?? 0) - delay;
  if (onlyBeyondMs && Math.abs(want - now) <= onlyBeyondMs) return;
  anim.currentTime = want + delay;
}

/**
 * Holds the sweep while the song is paused, and puts it back on the song when it is more than
 * DRIFT_MS off (a seek); looked at again until the line ends.
 */
export function pauseSweep(doc: Document, el: HTMLElement | null): void {
  clearTimeout(recheck);
  if (!el?.isConnected || !el.hasAttribute(SWEEP_ATTR) || clockMs(doc) == null) return;
  const paused = !clock!.playing;
  if (paused !== el.hasAttribute('data-sk-paused')) {
    el.toggleAttribute('data-sk-paused', paused);
    syncToSong(doc, el);
  } else if (!paused) syncToSong(doc, el, DRIFT_MS);
  recheck = setTimeout(() => pauseSweep(doc, el), 400);
}

/** "1:05" or "1:02:03" as seconds; NaN for anything else. */
function seconds(t: string): number {
  if (!/^\d+(:\d{1,2}){1,2}$/.test(t.trim())) return NaN;
  return t.trim().split(':').reduce((n, part) => n * 60 + Number(part), 0);
}

/** What the pause watch knows (dev kit). */
export const pauseState = () => ({ clock: clockMs(document), playing: clockPlaying() });

export function clearSweep(el: HTMLElement): void {
  el.removeAttribute(SWEEP_ATTR);
  el.removeAttribute('data-sk-paused');
  delete el.dataset.skSweepStart;
  delete el.dataset.skSweepLook;
  for (const p of ['img-a', 'size-a', 'pos-a', 'img-b', 'size-b', 'pos-b', 'img-c', 'size-c', 'pos-c', 'ms', 'ease', 'delay']) el.style.removeProperty(`--sk-sweep-${p}`);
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
 * The rows of a part of the line as drawn: a copy of its text set, unseen, in the part's font,
 * width and alignment, read back by the browser (each row's place within the part).
 */
function layout(doc: Document, el: HTMLElement, slot: Slot, text: string): { left: number; top: number; width: number; height: number }[] {
  const found = slotStyle(el, slot);
  if (!found) return [];
  const { box, style: st } = found;
  // Beside the line, in Spotify's view (on its body, a copy isn't laid out at all), transparent,
  // and gone again before anything is drawn.
  const copy = doc.createElement('div');
  Object.assign(copy.style, {
    position: 'absolute', left: '0', top: '0', opacity: '0', pointerEvents: 'none',
    width: `${box.clientWidth}px`, font: st.font, letterSpacing: st.letterSpacing, lineHeight: st.lineHeight,
    whiteSpace: st.whiteSpace, textAlign: st.textAlign, direction: st.direction, textTransform: st.textTransform,
  });
  copy.textContent = text;
  (el.parentElement ?? doc.body).append(copy);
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
