// Which lyric line is lit, by the song's own clock, while lines are swept word by word.
//
// Spotify lights a line by its own reckoning of where the song is, which is off from the audio
// by up to half a second either way, and differently each time playing starts (measured
// 2026-11-28: 0.5 s late in one run, 0.4 s early in the next, 1.4 s late after a reload). The
// word sweep follows the audio (sweep.ts), so the two disagreed at every line change: a line
// lit and dimmed, waiting for its first word, or lit half sung. Here the audio decides: every
// line with words is given the look of where it really is (sung, being sung, coming), from
// just before its first word. The looks are Spotify's own, read from an unseen copy of a line
// with each of the classes Spotify gives those states, so they follow every song's colours and
// Spotify's restyles; nothing about them is set by us. Spotify still scrolls by its own
// reckoning: early is how Better Lyrics scrolls on purpose, and late leaves the lit line a
// moment below the middle.
import { normalizeLine } from '../shared/fingerprint';
import { lineText } from './decorate';

export const LIT_ATTR = 'data-sk-lit';
type State = 'past' | 'now' | 'next';
const STATES: State[] = ['past', 'now', 'next'];
const HAS_WORDS = /[\p{L}\p{N}]/u;

/** The class Spotify gives a line in each state, as learned from its lines. */
const classOf: Partial<Record<State, string>> = {};
/** Spotify's look for each state (a line's colour and opacity), and when it was read. */
const looks: Partial<Record<State, { color: string; opacity: string; cls: string; at: number }>> = {};
/** Looks are read again this often: a song's colours change with the song. */
const LOOK_FRESH_MS = 1000;
/** Spotify's looks as read (dev kit). */
export const litLooks = () => ({ ...looks });
/** Whether Spotify's class for every state is known (until then, ask for another pass soon). */
export const looksKnown = () => STATES.every((st) => !!classOf[st]);

/** Spotify's look for a line class: an unseen copy of a line with that class, beside the lines. */
function lookOf(doc: Document, sample: HTMLElement, cls: string, now: number): { color: string; opacity: string } | null {
  const st = Object.entries(looks).find(([, l]) => l.cls === cls)?.[0] as State | undefined;
  const had = st ? looks[st] : undefined;
  if (had && now - had.at < LOOK_FRESH_MS) return had;
  const parent = sample.parentElement;
  if (!parent) return had ?? null;
  const copy = doc.createElement(sample.tagName);
  copy.className = cls;
  copy.textContent = '.';
  copy.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none';
  parent.append(copy);
  try {
    const cs = getComputedStyle(copy);
    return { color: cs.color, opacity: cs.opacity };
  } finally {
    copy.remove();
  }
}

/** For each line on screen, its place in the lyrics (`lines`), in order; null where none fits. */
export function placeLines(els: Element[], lines: string[]): (number | null)[] {
  const keys = lines.map(normalizeLine);
  let k = 0;
  return els.map((el) => {
    const own = normalizeLine(lineText(el));
    if (!own) return null;
    // The next line with this text, a few ahead at most (a line Spotify left out).
    for (let j = k; j < Math.min(keys.length, k + 4); j++) {
      if (keys[j] === own) {
        k = j + 1;
        return j;
      }
    }
    return null;
  });
}

/**
 * Lights the line `nowMs` is in (its start less `leadMs` reached; `starts` per line of the
 * lyrics, in order), and gives every other line the look of where it really is; with no clock
 * (null), leaves every line as Spotify has it. The line lit and its place, or null.
 */
export function lightLines(
  doc: Document,
  els: HTMLElement[],
  place: (number | null)[],
  starts: number[],
  nowMs: number | null,
  leadMs: number,
  now = Date.now(),
): { el: HTMLElement; j: number } | null {
  // Lines with any text, "♪" (an instrumental break) included: Spotify lights those too.
  const shown = els.filter((el) => (el.textContent ?? '').trim());
  // Spotify's classes for each state: the lines after the one it lights share one class, which
  // the last line has (learned once; the line it lights is then found by its class).
  let spotifyAt: number;
  if (classOf.now) spotifyAt = shown.map((el) => el.className).lastIndexOf(classOf.now);
  else {
    const coming = shown[shown.length - 1]?.className;
    spotifyAt = shown.length - 1;
    while (spotifyAt >= 0 && shown[spotifyAt].className === coming) spotifyAt--;
    if (spotifyAt >= 0 && coming) classOf.next = coming;
  }
  if (spotifyAt >= 0) {
    classOf.now = shown[spotifyAt].className;
    if (spotifyAt + 1 < shown.length) classOf.next = shown[spotifyAt + 1].className;
    if (spotifyAt > 0) classOf.past = shown[spotifyAt - 1].className;
  }

  let lit: { el: HTMLElement; j: number } | null = null;
  if (nowMs != null) {
    let j = -1;
    for (let i = 0; i < starts.length; i++) if (starts[i] - leadMs <= nowMs) j = i;
    // The line on screen at that place, or the last one before it that is.
    let best = -1;
    els.forEach((el, i) => { const p = place[i]; if (p != null && p <= j && (best < 0 || p >= (place[best] ?? -1))) best = i; });
    if (j >= 0 && best >= 0) lit = { el: els[best], j: place[best]! };
  }
  const litAt = lit ? shown.indexOf(lit.el) : -1;

  // The looks, read from Spotify's classes; a sung or coming look not known yet (early in a
  // song) borrows the other, rather than a line lit that isn't.
  const sample = shown[0];
  for (const st of STATES) {
    const cls = classOf[st];
    const look = cls && sample ? lookOf(doc, sample, cls, now) : null;
    if (look && cls) looks[st] = { ...look, cls, at: looks[st]?.cls === cls && now - (looks[st]?.at ?? 0) < LOOK_FRESH_MS ? looks[st]!.at : now };
  }
  const usable = (st: State): State | null => (looks[st] ? st : st === 'past' && looks.next ? 'next' : st === 'next' && looks.past ? 'past' : null);
  const clocked = nowMs != null && !!looks.now;

  // Only lines with words are given a look ("♪" is Spotify's to draw).
  shown.forEach((el, i) => {
    if (!clocked || !HAS_WORDS.test(el.textContent ?? '')) {
      if (el.hasAttribute(LIT_ATTR)) el.removeAttribute(LIT_ATTR);
      return;
    }
    const ours: State = litAt < 0 ? 'next' : i < litAt ? 'past' : i === litAt ? 'now' : 'next';
    const use = usable(ours);
    if (!use) el.removeAttribute(LIT_ATTR);
    else if (el.getAttribute(LIT_ATTR) !== use) el.setAttribute(LIT_ATTR, use);
  });
  const root = doc.documentElement.style;
  for (const st of STATES) {
    const look = looks[st];
    if (!look) continue;
    if (root.getPropertyValue(`--sk-lit-${st}-color`) !== look.color) root.setProperty(`--sk-lit-${st}-color`, look.color);
    if (root.getPropertyValue(`--sk-lit-${st}-opacity`) !== look.opacity) root.setProperty(`--sk-lit-${st}-opacity`, look.opacity);
  }
  return lit;
}

/** Leaves every line as Spotify has it. */
export function unlight(root: ParentNode = document): void {
  for (const el of root.querySelectorAll(`[${LIT_ATTR}]`)) el.removeAttribute(LIT_ATTR);
}
