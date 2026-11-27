// Which lyric line is lit, by the song's own clock, while lines are swept word by word.
//
// Spotify lights a line by its own reckoning of where the song is, which is off from the audio
// by up to half a second either way, and differently each time playing starts (measured
// 2026-11-28: 0.5 s late in one run, 0.4 s early in the next). The word sweep follows the audio
// (sweep.ts), so the two disagreed at every line change: a line lit and dimmed, waiting for
// its first word, or lit half sung. Here the audio decides: a line is lit from just before its
// first word, and lines Spotify sees otherwise are given the look Spotify gives the state they
// are really in (sung, being sung, coming), copied from Spotify's own lines, never set by us.
// Spotify still scrolls by its own reckoning: early is how Better Lyrics scrolls on purpose,
// and late leaves the lit line a moment below the middle.
import { normalizeLine } from '../shared/fingerprint';
import { lineText } from './decorate';

export const LIT_ATTR = 'data-sk-lit';
type State = 'past' | 'now' | 'next';
const STATES: State[] = ['past', 'now', 'next'];
const HAS_WORDS = /[\p{L}\p{N}]/u;

/** Spotify's look for each state (the line element's colour and opacity), as last seen settled. */
const looks: Partial<Record<State, { color: string; opacity: string }>> = {};
/** The line Spotify lights, and since when (its look is read once it has settled). */
let spotifyNow: { el: Element | null; since: number } = { el: null, since: 0 };
/** Spotify fades a line's look over 0.1 s: read only after this long. */
const SETTLED_MS = 300;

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
  at = performance.now(),
): { el: HTMLElement; j: number } | null {
  const worded = els.filter((el) => HAS_WORDS.test(el.textContent ?? ''));
  // Spotify's own states: the lines after the one it lights share one class, which the last line has.
  const coming = worded[worded.length - 1]?.className;
  let s = worded.length - 1;
  while (s >= 0 && worded[s].className === coming) s--;
  const spotifyAt = s; // -1: none lit yet
  if (worded[s] !== spotifyNow.el) spotifyNow = { el: worded[s] ?? null, since: at };

  let lit: { el: HTMLElement; j: number } | null = null;
  if (nowMs != null) {
    let j = -1;
    for (let i = 0; i < starts.length; i++) if (starts[i] - leadMs <= nowMs) j = i;
    // The line on screen at that place, or the last one before it that is.
    let best = -1;
    els.forEach((el, i) => { const p = place[i]; if (p != null && p <= j && (best < 0 || p >= (place[best] ?? -1))) best = i; });
    if (j >= 0 && best >= 0) lit = { el: els[best], j: place[best]! };
  }
  const litAt = lit ? worded.indexOf(lit.el) : -1;

  worded.forEach((el, i) => {
    const theirs: State = spotifyAt < 0 ? 'next' : i < spotifyAt ? 'past' : i === spotifyAt ? 'now' : 'next';
    const ours: State | null = nowMs == null ? null : litAt < 0 ? 'next' : i < litAt ? 'past' : i === litAt ? 'now' : 'next';
    if (ours == null || ours === theirs) {
      const had = el.hasAttribute(LIT_ATTR);
      el.removeAttribute(LIT_ATTR);
      // Spotify's own look for this state, read where it has settled and is Spotify's alone: two
      // lines either side of the one it lights (those next to it change as it moves on), or that
      // line itself once lit for a while; never a line just given back (it fades over 0.1 s).
      const settled = theirs === 'now' ? at - spotifyNow.since >= SETTLED_MS : Math.abs(i - spotifyAt) === 2;
      if (settled && spotifyAt >= 0 && !had) {
        const st = getComputedStyle(el);
        looks[theirs] = { color: st.color, opacity: st.opacity };
      }
    } else {
      // A look not read yet (early in a song, Spotify hasn't lit a line two past one): the other
      // unlit look, rather than two lines lit at once.
      const use = looks[ours] ? ours : ours === 'past' && looks.next ? 'next' : ours === 'next' && looks.past ? 'past' : null;
      if (use) el.setAttribute(LIT_ATTR, use);
      else el.removeAttribute(LIT_ATTR);
    }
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
