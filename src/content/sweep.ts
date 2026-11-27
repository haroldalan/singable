// The word sweep: the line being sung fills in as it is sung, every part of it shown (the
// original, the romanized line, the translation) at the same pace, with a soft edge; the rest
// of it is dimmed. Drawn like the "about to change" band (decorate.ts): a mask on each part,
// animated by the browser, so nothing runs per frame. When Spotify marks a line (the moment the
// song reaches it), the line gets one animation, from its start to its end, of a single number
// (--sk-p, 0 to 1) that each part's mask follows row by row, at the pace of the words' own
// times (a linear() curve). Only lines with word times sweep (Unison's, wordAlign.ts): a pace
// guessed from a line's length was often visibly wrong, and the owner preferred none to a
// guess (2026-11-28). Where the rows are comes from the browser: a copy of each part's text,
// set unseen in the same font and width. Held while the song is paused.
//
// Timed by the song's own clock (the media element playing it, sent by the page: setClock):
// Spotify marks a line about half a second after it starts, so the fill waits for, or catches
// up with, the song. Without that clock (the song playing on another device), by Spotify's
// progress bar and play button.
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

/** The player bar's time (m:ss) as last seen, and when it last changed: it moves every second while the song plays. */
let shownTime = '';
let timeMovedAt = -Infinity;
/** How long the time may stand still before the song counts as paused. */
const STILL_MS = 1300;
/** The fill this far from the song: a seek (the progress bar itself is up to a second off while playing). */
const SEEK_MS = 1500;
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

/** The media element's time as last sent (PageEvents.clock). */
let clock: { ms: number; playing: boolean; rate: number; at: number } | null = null;
/** A fill this far from the song's clock is put back on it (a seek). */
const DRIFT_MS = 120;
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
  return !was || was.playing !== next.playing || before == null || Math.abs(before - next.ms) > DRIFT_MS * 2;
}

/** The clock's time now, extrapolated while playing; null when it can't be trusted. */
export function clockMs(doc?: Document): number | null {
  if (!clock) return null;
  const age = Date.now() - clock.at;
  if (clock.playing) return age <= CLOCK_FRESH_MS ? clock.ms + age * clock.rate : null;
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
  // Already some way into the line (the page reloaded, the lyrics were reopened, the song was
  // paused mid-line): the fill starts there, not at the line's start.
  // By the song's clock, also before the line starts (Spotify marked it early): the fill waits.
  const at = songPosition(doc);
  const inLine = at != null && (line.nextStartMs == null || at.ms < line.nextStartMs);
  const into = !inLine ? 0 : at.exact ? Math.max(at.ms - line.startMs, -2000) : Math.max(0, at.ms - line.startMs);
  el.style.setProperty('--sk-sweep-delay', `${-Math.round(into + LEAD_MS)}ms`);
  el.dataset.skSweepStart = String(line.startMs);
  el.setAttribute(SWEEP_ATTR, swept.join(' '));
}

/** What the masks depend on: which parts are shown, their texts, and the line's width. */
function lookOf(el: HTMLElement): string {
  return [el.getAttribute('data-sk-big'), el.getAttribute('data-sk-a'), el.getAttribute('data-sk-b'), el.hasAttribute('data-sk-hide'), el.hasAttribute('data-sk-compact'), el.clientWidth].join('\n');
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
    // rows end to end), then fading out; under them, the whole part dimmed.
    const total = rows.reduce((n, r) => n + r.width, 0);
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
    el.style.setProperty(`--sk-sweep-img-${slot}`, imgs.join(', '));
    el.style.setProperty(`--sk-sweep-size-${slot}`, sizes.join(', '));
    el.style.setProperty(`--sk-sweep-pos-${slot}`, poses.join(', '));
    swept.push(slot);
  }
  el.dataset.skSweepLook = lookOf(el);
  return swept;
}

/**
 * Puts the fill where the song is: on a pause or a resume, when Spotify's position is exact
 * (while playing it moves in one-second steps), so a paused line shows the same point however
 * it is shown again (the page reloaded, the lyrics reopened); and after a seek, when the fill
 * is more than `onlyBeyondMs` from the song.
 */
function syncToSong(doc: Document, el: HTMLElement, onlyBeyondMs = 0): void {
  const pos = songPosition(doc);
  const start = Number(el.dataset.skSweepStart);
  const anim = el.getAnimations?.().find((a) => (a as CSSAnimation).animationName === 'sk-sweep');
  if (pos == null || !Number.isFinite(start) || !anim?.effect) return;
  // The animation's active time is its current time less its delay.
  const delay = Number(anim.effect.getTiming().delay) || 0;
  const want = pos.exact ? pos.ms - start + LEAD_MS : Math.max(0, pos.ms - start + LEAD_MS);
  const now = Number(anim.currentTime ?? 0) - delay;
  if (onlyBeyondMs && Math.abs(want - now) <= onlyBeyondMs) return;
  anim.currentTime = want + delay;
}

/**
 * Where the song is, in ms: by its clock (exact), else by Spotify's progress bar, which draws it
 * as a share of the song's length (a custom property with many decimals) on a range input whose
 * max is the length: exact while paused, in one-second steps while playing. null when neither
 * can be read.
 */
function songPosition(doc: Document): { ms: number; exact: boolean } | null {
  const c = clockMs(doc);
  if (c != null) return { ms: c, exact: true };
  const bar = doc.querySelector('[data-testid="playback-progressbar"]');
  const max = Number(bar?.querySelector('input[type="range"]')?.getAttribute('max'));
  const drawn = bar?.querySelector<HTMLElement>('[style*="--progress-bar-transform"]')?.style.getPropertyValue('--progress-bar-transform');
  const share = parseFloat(drawn ?? '');
  return Number.isFinite(max) && max > 0 && Number.isFinite(share) ? { ms: (share / 100) * max, exact: false } : null;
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
    // Playing: the time ticks on by one second. A seek (playing or paused) jumps it anywhere,
    // and a pause sets it once more to where it stopped: neither is a sign of playing.
    const ticked = seconds(time) - seconds(shownTime) === 1;
    if (ticked) {
      timeMovedAt = now;
      // Learned while the button has held still (a pause changes both at once).
      if (now - labelChangedAt >= 1500) playingLabel = label;
    }
    shownTime = time;
  }
  if (!el?.isConnected || !el.hasAttribute(SWEEP_ATTR)) return;
  // The song's clock when there is one; else the button, once its playing label is known (at
  // once, both ways); until then, the time.
  const exact = clockMs(doc) != null;
  const paused = exact ? !clock!.playing : playingLabel != null ? label !== playingLabel : now - timeMovedAt >= STILL_MS;
  if (paused !== el.hasAttribute('data-sk-paused')) {
    el.toggleAttribute('data-sk-paused', paused);
    syncToSong(doc, el);
  } else if (!paused) {
    // Off the song (a seek; by the progress bar, more than its one-second steps): back on it.
    syncToSong(doc, el, exact ? DRIFT_MS : SEEK_MS);
  }
  recheck = setTimeout(() => pauseSweep(doc, el), 400);
}

/** "1:05" or "1:02:03" as seconds; NaN for anything else. */
function seconds(t: string): number {
  if (!/^\d+(:\d{1,2}){1,2}$/.test(t.trim())) return NaN;
  return t.trim().split(':').reduce((n, part) => n * 60 + Number(part), 0);
}

/** What the pause watch knows (dev kit). */
export const pauseState = () => ({ shownTime, sinceMovedMs: Math.round(performance.now() - timeMovedAt), playingLabel, clock: clockMs(document) });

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
