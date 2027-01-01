// Draws processed lines into Spotify's lyrics view without touching React's nodes:
// attributes on each line element + the stylesheet below.
//
// A Spotify lyrics line is one block holding one text block. A decorated line becomes a
// column of three slots: Spotify's own text, our ::before, our ::after. Spotify's text is
// the original line (or, for a restored song, Spotify's romanization); ::before holds the
// other of the two; ::after holds the translation. Flex `order` puts the main line first,
// then whatever is shown beneath in one fixed order: original, romanization, translation.
import { matchLineEnd } from '../shared/lineEnd';
import type { Settings } from '../shared/types';
import type { LineInfo } from './lineStore';
import { sameWords } from '../shared/lineMix';

export const LINE_SELECTOR = '[data-testid="lyrics-line"]';
const L = LINE_SELECTOR;

export const STYLE = `
${L}[data-sk-big] { display: flex !important; flex-direction: column; }
${L}[data-sk-big] > * { order: 1; }
${L}[data-sk-a]::before { content: attr(data-sk-a); order: 2; }
${L}[data-sk-b]::after { content: attr(data-sk-b); order: 3; }
${L}[data-sk-alias] > * { order: 2; }
${L}[data-sk-alias][data-sk-a]::before { order: 1; }
${L}[data-sk-a]::before, ${L}[data-sk-b]::after { display: block; white-space: pre-line; unicode-bidi: plaintext; }
${L}[data-sk-hide] > * { display: none !important; }
/* The main line first, at Spotify's size. */
${L}[data-sk-big="a"]::before, ${L}[data-sk-big="b"]::after, ${L}[data-sk-big="c"] > * { order: 0; }
/* Lines beneath: smaller and quieter. */
${L}[data-sk-big]:not([data-sk-big="c"]) > *,
${L}[data-sk-big]:not([data-sk-big="a"])::before,
${L}[data-sk-big]:not([data-sk-big="b"])::after {
  /* Never under 13 px: Spotify shrinks its lines in a narrow window, and these went to 11. */
  font-size: max(0.56em, 13px) !important;
  line-height: 1.4;
  font-weight: 600;
  opacity: 0.72;
  margin-top: 0.15em;
}
/* The translation beneath reads differently from the lines in the song's own words. */
${L}[data-sk-big]:not([data-sk-big="b"])::after { font-weight: 400; opacity: 0.8; margin-top: 0.35em; }
/* Spotify's small lyrics card (sidebar) and narrow views: the main line only. A line we don't
   decorate keeps its own text: it has no slots to choose between. */
${L}[data-sk-compact][data-sk-big]:not([data-sk-big="c"]) > *,
${L}[data-sk-compact][data-sk-big]:not([data-sk-big="a"])::before,
${L}[data-sk-compact][data-sk-big]:not([data-sk-big="b"])::after { display: none !important; }
/* A line with right-to-left text in it reads one way in all its slots: its main line's.
   plaintext keeps each slot's characters in order, but would also align each slot by its own
   script (an Arabic line to the right, its English translation beneath it to the left):
   match-parent aligns them all by the line's direction (-webkit- for Chrome). */
${L}[data-sk-dir="ltr"] { direction: ltr; text-align: start; }
${L}[data-sk-dir="rtl"] { direction: rtl; text-align: start; }
${L}[data-sk-dir] > *, ${L}[data-sk-dir]::before, ${L}[data-sk-dir]::after { text-align: match-parent; text-align: -webkit-match-parent; }
/* A line that is about to change (its song is being romanized or translated): a band of
   light crosses its main line until it does, so nobody is left wondering whether anything is
   coming. Only lines that will change, and only their main line: what is beneath stays still.
   A mask, not a colour: the line keeps the colour Spotify gives it (sung, current, to come),
   whatever the song's background. It starts after a moment and shows nothing before that:
   most songs are ready sooner (a cached song at once), and theirs would only be a flicker.
   The rest of the line then dims gradually (--sk-dim, fully opaque until then), not at once.
   The band is the same size on every line, in px: the lines sweep together, not one pulse each. */
@property --sk-dim { syntax: '<number>'; inherits: false; initial-value: 1; }
${L}[data-sk-wait]:not([data-sk-big]) > *,
${L}[data-sk-wait][data-sk-big="c"] > *,
${L}[data-sk-wait][data-sk-big="a"]::before,
${L}[data-sk-wait][data-sk-big="b"]::after {
  mask-image: linear-gradient(90deg, rgba(0, 0, 0, var(--sk-dim)), #000 800px, rgba(0, 0, 0, var(--sk-dim)) 1600px);
  mask-size: 1600px 100%;
  animation: sk-wait 1.4s ease-in-out 0.3s infinite, sk-wait-in 0.6s ease-out 0.3s both;
}
/* One band width a sweep: from just before the line's start to well past most lines' end. */
@keyframes sk-wait {
  from { mask-position: -1100px 0; }
  to { mask-position: 500px 0; }
}
@keyframes sk-wait-in {
  from { --sk-dim: 1; }
  to { --sk-dim: 0.5; }
}
/* Reduced motion: the line dims while it waits, and nothing moves. */
@keyframes sk-wait-still {
  from, to { mask-image: linear-gradient(rgba(0, 0, 0, 0.6), rgba(0, 0, 0, 0.6)); }
}
@media (prefers-reduced-motion: reduce) {
  ${L}[data-sk-wait]:not([data-sk-big]) > *,
  ${L}[data-sk-wait][data-sk-big="c"] > *,
  ${L}[data-sk-wait][data-sk-big="a"]::before,
  ${L}[data-sk-wait][data-sk-big="b"]::after { animation: sk-wait-still 1s linear 0.3s infinite; }
}
/* The browser's own scroll anchoring holds the top visible line when ours change height; the
   line that must hold still is the one being sung (see holdLine in view.ts). */
${L} { overflow-anchor: none; }
/* Spotify's "no lyrics" message in a view we opened: the box for the lines stays a full view
   tall under it, empty, and the view scrolls into that blank. Held still while our notice shows. */
[data-sk-still] { overflow: hidden !important; }
/* The word sweep on the line being sung (sweep.ts): one animation of --sk-p from 0 to 1 (how
   much of the line is sung), which the mask on each part of it shown follows row by row; held while
   paused. A plain number: Firefox doesn't resolve a var() in a keyframe, so it can't be a length
   taken from one. */
@property --sk-p { syntax: '<number>'; inherits: true; initial-value: 0; }
@keyframes sk-sweep { from { --sk-p: 0; } to { --sk-p: 1; } }
${L}[data-sk-sweep] { animation: sk-sweep var(--sk-sweep-ms) var(--sk-sweep-ease) var(--sk-sweep-delay) both; }
${L}[data-sk-sweep][data-sk-paused] { animation-play-state: paused; }
${L}[data-sk-sweep~="a"]::before { mask-image: var(--sk-sweep-img-a); mask-size: var(--sk-sweep-size-a); mask-position: var(--sk-sweep-pos-a); mask-repeat: no-repeat; }
${L}[data-sk-sweep~="b"]::after { mask-image: var(--sk-sweep-img-b); mask-size: var(--sk-sweep-size-b); mask-position: var(--sk-sweep-pos-b); mask-repeat: no-repeat; }
${L}[data-sk-sweep~="c"] > * { mask-image: var(--sk-sweep-img-c); mask-size: var(--sk-sweep-size-c); mask-position: var(--sk-sweep-pos-c); mask-repeat: no-repeat; }
/* A line lit by the song's own clock rather than Spotify's (litLine.ts): the look Spotify gives
   that state, read from its own lines. */
${L}[data-sk-lit="now"] { color: var(--sk-lit-now-color) !important; opacity: var(--sk-lit-now-opacity) !important; }
${L}[data-sk-lit="past"] { color: var(--sk-lit-past-color) !important; opacity: var(--sk-lit-past-opacity) !important; }
${L}[data-sk-lit="next"] { color: var(--sk-lit-next-color) !important; opacity: var(--sk-lit-next-opacity) !important; }
/* The credit some found lyrics come with, linked in Spotify's own footer (credit.ts). Above the
   clear strip Spotify keeps along the bottom of the lyrics view, which the footer sits under
   once the lyrics are scrolled to their end (it took the clicks, 2026-11-28). */
[data-sk-credit] { position: relative; z-index: 2; }
[data-sk-credit] a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
/* A line passing under the switcher where it sits over the lines (a narrow window): the part
   under it fades out, the line only, never the colour Spotify paints behind (pill.ts sets how
   far down). */
${L}[data-sk-cut] { mask-image: linear-gradient(transparent var(--sk-cut), #000 calc(var(--sk-cut) + 16px)); }
`;

export interface Decoration {
  /** ::before: the romanization (the original script, on a restored song's line). */
  a: string | null;
  /** ::after: the translation. */
  b: string | null;
  /** Which slot is the main line: a, b, or c (Spotify's own text). null: not decorated. */
  big: 'a' | 'b' | 'c' | null;
  /** Spotify's own text is not shown. */
  hide: boolean;
  /** Spotify's own text is its romanization of a song we restored (a then holds the original). */
  alias: boolean;
  /** The direction of the main line, for a line with right-to-left text in it: all its slots take it. */
  dir: 'ltr' | 'rtl' | null;
}

export const NONE: Decoration = { a: null, b: null, big: null, hide: false, alias: false, dir: null };

// Hebrew, Arabic, Syriac, Thaana, NKo (U+0590-08FF) and the Hebrew/Arabic presentation forms.
// Escapes on purpose: a literal U+FB1D was once rewritten as two characters, which stretched the
// class over every script up to U+FDFF.
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
/** Whether a text reads right to left: its first letter does (as dir="auto" decides). */
const readsRtl = (text: string) => RTL.test(text.match(/\p{L}/u)?.[0] ?? '');

/**
 * What a line should show under these settings. Pure. The main line alone, two lines (the
 * original beneath it), or all three in every mode; Original mode alone is Spotify as it is. `aliased`: Spotify's text on screen
 * is its romanization of `original` (a restored song). In translated mode, a line whose
 * translation hasn't arrived (or can't be had) shows as in romanized mode, never bare.
 */
export function decoration(original: string, info: LineInfo | undefined, s: Settings, aliased = false): Decoration {
  // No words (an instrumental "♪"): nothing to romanize or translate. Left as Spotify draws it.
  if (!/\p{L}/u.test(original)) return NONE;
  const differs = (x: string | null | undefined) => (x && x !== original ? x : null);
  const rom = differs(info?.romanized);
  // A translation that is the original again (Google sent it back; only its case or
  // punctuation differs, e.g. from a translation cached before 4.0.0) is no translation.
  const translated = info?.translated?.[s.targetLang];
  const tr = translated && !sameWords(translated, original) ? matchLineEnd(original, translated) : null;
  const big: 'O' | 'R' | 'T' =
    s.mode === 'translated' ? (tr ? 'T' : rom ? 'R' : 'O') : s.mode === 'romanized' && rom ? 'R' : 'O';
  // Further rows beneath the translation: its transliteration, then the other languages.
  const rows: string[] = [];
  if (s.mode === 'translated' || s.allLines) {
    for (const lang of [s.targetLang, ...s.extraLangs]) {
      const text = lang === s.targetLang ? tr : info?.translated?.[lang];
      if (!text || sameWords(text, original)) continue;
      if (lang !== s.targetLang && !(tr && sameWords(text, tr))) rows.push(matchLineEnd(original, text));
      const latin = s.translitLangs.includes(lang) ? info?.translit?.[lang] : null;
      if (latin && !sameWords(latin, original)) rows.push(latin);
    }
  }
  // The original is on screen as the main line, or beneath it with two lines (or all three) on.
  // Romanization and translation join it beneath only when all three lines are on.
  const showO = big === 'O' || s.twoLines || s.allLines;
  // A translation equal to the romanization (a name, a number, a vocalise) is shown once: as the
  // main line when it is the main line, otherwise not beneath the romanization again.
  const same = !!tr && !!rom && sameWords(tr, rom);
  const showR = !!rom && (big === 'R' || (s.allLines && !(big === 'T' && same)));
  const showT = !!tr && (big === 'T' || (s.allLines && !same));
  const bigText = big === 'R' ? rom! : big === 'T' ? tr! : original;
  // The original counts even when hidden: it is still the line's text, which dir="auto" goes by.
  const rtl = RTL.test(original) || (showR && RTL.test(rom!)) || (showT && RTL.test(tr!)) || rows.some((x) => RTL.test(x));
  const dir = rtl ? (readsRtl(bigText) ? 'rtl' : 'ltr') : null;
  const b = showT ? tr : null;
  if (!aliased) {
    if (big === 'O' && !showR && !showT && !rows.length) return NONE;
    if (rows.length) {
      // A main translation moves to ::before, so that ::after can hold all the rows beneath.
      const under = [big !== 'T' ? b : null, ...rows].filter(Boolean).join('\n');
      if (big === 'T') return { a: tr, b: [showR ? rom : null, under].filter(Boolean).join('\n'), big: 'a', hide: !showO, alias: false, dir };
      return { a: showR ? rom : null, b: under, big: big === 'O' ? 'c' : 'a', hide: !showO, alias: false, dir };
    }
    return { a: showR ? rom : null, b, big: big === 'O' ? 'c' : big === 'R' ? 'a' : 'b', hide: !showO, alias: false, dir };
  }
  // Spotify's text on screen is its romanization of the line (a copy put over Spotify's lines).
  // Ours is the romanization: Spotify's text is hidden, the main line goes in ::before and the
  // lines beneath, in their fixed order, in ::after.
  if (rom) {
    const main = big === 'R' ? rom : big === 'T' ? tr! : original;
    const beneath = [
      showO && big !== 'O' ? original : null,
      showR && big !== 'R' ? rom : null,
      showT && big !== 'T' ? tr : null,
      ...rows,
    ].filter((x): x is string => !!x);
    return { a: main, b: beneath.length ? beneath.join('\n') : null, big: 'a', hide: true, alias: false, dir };
  }
  // Ours isn't ready: Spotify's romanization stands in, the original script in ::before.
  if (big === 'R' && !showO && !showT && !rows.length) return NONE;
  if (rows.length && big === 'T') return { a: tr, b: [showO ? original : null, ...rows].filter(Boolean).join('\n'), big: 'a', hide: !showR, alias: false, dir };
  if (rows.length) return { a: showO ? original : null, b: [b, ...rows].filter(Boolean).join('\n'), big: big === 'O' ? 'a' : 'c', hide: !showR, alias: true, dir };
  return { a: showO ? original : null, b, big: big === 'O' ? 'a' : big === 'R' ? 'c' : 'b', hide: !showR, alias: true, dir };
}

function setAttr(el: Element, name: string, value: string | null) {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/** The line's own text (our ::before/::after content is not part of textContent). */
export function lineText(el: Element): string {
  return (el.textContent ?? '').trim();
}

/** Whether the line already shows this decoration (nothing to write, nothing moves). */
export function shows(el: Element, d: Decoration): boolean {
  const on = !!d.big;
  return (
    el.getAttribute('data-sk-a') === d.a &&
    el.getAttribute('data-sk-b') === d.b &&
    el.getAttribute('data-sk-big') === d.big &&
    el.hasAttribute('data-sk-hide') === (d.hide && on) &&
    el.hasAttribute('data-sk-alias') === (d.alias && on) &&
    el.getAttribute('data-sk-dir') === (on ? d.dir : null)
  );
}

export function apply(el: Element, d: Decoration) {
  setAttr(el, 'data-sk-a', d.a);
  setAttr(el, 'data-sk-b', d.b);
  setAttr(el, 'data-sk-big', d.big);
  setAttr(el, 'data-sk-hide', d.hide && d.big ? '' : null);
  setAttr(el, 'data-sk-alias', d.alias && d.big ? '' : null);
  setAttr(el, 'data-sk-dir', d.big ? d.dir : null);
}

const ATTRS = ['data-sk-a', 'data-sk-b', 'data-sk-big', 'data-sk-hide', 'data-sk-alias', 'data-sk-dir', 'data-sk-compact', 'data-sk-wait', 'data-sk-still', 'data-sk-cut', 'data-sk-sweep', 'data-sk-paused', 'data-sk-sweep-start', 'data-sk-sweep-look', 'data-sk-lit'];

export function clear(root: ParentNode = document) {
  for (const el of root.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(','))) {
    for (const a of ATTRS) el.removeAttribute(a);
  }
  // Our links in Spotify's footer (credit.ts): back to its plain text.
  for (const el of root.querySelectorAll('[data-sk-credit]')) el.replaceWith(el.textContent ?? '');
}

/** The element that scrolls Spotify's lyrics view (inside `container`), or null. */
export function viewScroller(container: Element | null): HTMLElement | null {
  if (!container) return null;
  const win = container.ownerDocument.defaultView ?? window;
  for (const el of container.querySelectorAll<HTMLElement>('*')) {
    const o = win.getComputedStyle(el).overflowY;
    if ((o === 'auto' || o === 'scroll' || el.hasAttribute('data-sk-still')) && el.clientHeight > 50) return el;
  }
  return null;
}
