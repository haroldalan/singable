// The mini player: a floating window (Document Picture-in-Picture) that stays on top of other
// windows, with the song's lines as the lyrics view shows them and Spotify's own controls.
// Opened only by the listener (a button beside Spotify's full screen button, or Alt+Shift+M):
// never by itself. Its size is the window's own: drag an edge and it changes between a strip,
// the compact default and a large view. Everything on it stays on screen (nothing appears on
// hover or fades). Colours, letters and controls are Spotify's own look.
import type { Mode, TimedWord } from '../../shared/types';
import { modeForKey } from '../keys';
import type { Palette } from '../../shared/palette';
import { t } from '../../shared/i18n';
import type { Notice } from '../pill';
import { betweenSongs, clockText, isWide, letterSizes, lineAt, litLength, sizeFor, songSeen, sungShare, type MiniLine, type MiniSize } from './lines';
import { press, readBar, seek, type BarState } from './player';

/** The song's lines for the mini player. `key` changes whenever any of them does. */
export interface MiniLyrics {
  key: string;
  lines: MiniLine[];
  /** When each line is sung (ms), null for lyrics that aren't synced. */
  starts: number[] | null;
  /** Each line's words with their times, when the song has them and Word by word is on. */
  words: (TimedWord[] | undefined)[] | null;
}

/** The lyrics view's notice, and what the window says differently. */
export type MiniNotice = Notice & { instrumental?: boolean };

export interface MiniSource {
  /** The lines of the song in the player bar, null when there are none (yet). */
  lyrics(): MiniLyrics | null;
  /** Why there are no lines: the notice the lyrics view would show, and more about it. */
  notice(): MiniNotice | null;
  palette(): Palette | null;
  /** The song's own clock (the audio playing in this tab): null when it isn't playing here. */
  clock(): { ms: number | null; playing: boolean };
  /** The line being sung changed (its place in the lyrics). */
  sung(index: number | null): void;
  /** Time for the next line, `lead` ms early, as the lyrics view lights it. */
  lead: number;
  /** O, R or T pressed in the window: the mode, as the same key in Spotify's lyrics view. */
  pick(mode: Mode): void;
}

interface PipApi extends EventTarget {
  window: Window | null;
  requestWindow(o?: { width?: number; height?: number }): Promise<Window>;
}

export const pipApi = (): PipApi | null =>
  (window as unknown as { documentPictureInPicture?: PipApi }).documentPictureInPicture ?? null;

const ICONS = {
  play: ['M7 4.2v15.6a.8.8 0 0 0 1.2.7l12.5-7.8a.8.8 0 0 0 0-1.4L8.2 3.5A.8.8 0 0 0 7 4.2z'],
  pause: ['M6 4h4v16H6zM14 4h4v16h-4z'],
  prev: ['M5 4h2.2v16H5zM19.2 4.6v14.8a.7.7 0 0 1-1.1.6L8.6 12.6a.7.7 0 0 1 0-1.2l9.5-7.4a.7.7 0 0 1 1.1.6z'],
  next: ['M16.8 4H19v16h-2.2zM4.8 4.6v14.8a.7.7 0 0 0 1.1.6l9.5-7.4a.7.7 0 0 0 0-1.2L5.9 4a.7.7 0 0 0-1.1.6z'],
  like: ['M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zM1 12a11 11 0 1 1 22 0 11 11 0 0 1-22 0z', 'M12.75 7v4.25H17v1.5h-4.25V17h-1.5v-4.25H7v-1.5h4.25V7z'],
  liked: ['M1 12a11 11 0 1 1 22 0 11 11 0 0 1-22 0zm16.5-3.6-1.1-1-6.1 6.3-2.8-2.9-1.1 1.1 3.9 3.9z'],
  elsewhere: ['M6 2.75C6 1.78 6.78 1 7.75 1h8.5C17.22 1 18 1.78 18 2.75v18.5c0 .97-.78 1.75-1.75 1.75h-8.5C6.78 23 6 22.22 6 21.25zm1.75-.25a.25.25 0 0 0-.25.25v18.5c0 .14.11.25.25.25h8.5a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 12a4 4 0 1 1 8 0 4 4 0 0 1-8 0zm4-7.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z'],
};
const SVG = 'http://www.w3.org/2000/svg';
/** Under this height (px) the compact window leaves out the song's name and picture for more lines. */
const SHORT = 260;
/** A strip narrower than this shows no cover (px): the line has 130–270 px instead of 50–170. */
const NARROW_STRIP = 420;

function icon(doc: Document, name: keyof typeof ICONS): SVGSVGElement {
  const el = doc.createElementNS(SVG, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('fill', 'currentColor');
  for (const d of ICONS[name]) {
    const path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill-rule', 'evenodd');
    el.append(path);
  }
  return el;
}

/** A podcast's 15 seconds back or forward: a ring with its arrow at the top, and "15" inside. */
function skipIcon(doc: Document, back: boolean): SVGSVGElement {
  const el = doc.createElementNS(SVG, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('class', 'skip');
  const ring = doc.createElementNS(SVG, 'path');
  ring.setAttribute('d', back ? 'M12 3.5A8.5 8.5 0 1 1 3.5 12' : 'M12 3.5A8.5 8.5 0 1 0 20.5 12');
  Object.entries({ fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7' }).forEach(([k, v]) => ring.setAttribute(k, v));
  const head = doc.createElementNS(SVG, 'path');
  head.setAttribute('d', back ? 'M12.5 0.8 8.3 3.5l4.2 2.7z' : 'M11.5 0.8l4.2 2.7-4.2 2.7z');
  head.setAttribute('fill', 'currentColor');
  const num = doc.createElementNS(SVG, 'text');
  Object.entries({ x: '12', y: '15.6', 'text-anchor': 'middle', 'font-size': '9', 'font-weight': '700', fill: 'currentColor' }).forEach(([k, v]) => num.setAttribute(k, v));
  num.textContent = '15';
  el.append(ring, head, num);
  return el;
}

/** An element with a class, and children (elements or text). */
function h(doc: Document, tag: string, cls: string, ...kids: (Node | string)[]): HTMLElement {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  el.append(...kids);
  return el;
}

/** The mini player's look. Letters are Spotify's (its font, copied in with its stylesheets). */
const css = (font: string) => `
html, body { margin: 0; height: 100%; background: var(--ground, #121212); overflow: hidden; }
.mp { position: fixed; inset: 0; box-sizing: border-box; display: grid; padding: 12px 16px 12px; gap: 8px;
  grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr) auto auto;
  grid-template-areas: "head" "where" "lyrics" "progress" "controls";
  background: var(--ground, #121212); color: #fff; font-family: ${font}; -webkit-font-smoothing: antialiased;
  transition: background-color 0.6s; }
.mp * { box-sizing: border-box; }
.mp button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; color: inherit; }
.mp button:focus-visible, .mp input:focus-visible, .mp a:focus-visible { outline: 2px solid #fff; outline-offset: 2px; border-radius: 4px; }
.head { grid-area: head; display: flex; align-items: center; gap: 10px; min-width: 0; }
.art { width: 40px; height: 40px; border-radius: 4px; object-fit: cover; flex: none; background: rgba(0,0,0,0.25); }
.art[src=""] { visibility: hidden; }
.meta { min-width: 0; display: flex; flex-direction: column; }
.title { font-size: 14px; font-weight: 700; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sub { font-size: 12px; line-height: 1.35; color: rgba(255,255,255,0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.where { grid-area: where; display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: #1ed760; }
.where svg { width: 14px; height: 14px; flex: none; }
.where[hidden], .msg[hidden], .lyrics[hidden] { display: none; }
.lyrics { grid-area: lyrics; min-height: 0; display: flex; flex-direction: column; justify-content: flex-start;
  gap: calc(var(--line, 18px) * 0.5); overflow-y: auto; scrollbar-width: none; }
.lyrics::-webkit-scrollbar { display: none; }
/* As Spotify's lyrics view: every line the same size; the one being sung white, those to come in
   the song's colour, those sung dimmer; each change of colour a tenth of a second (Spotify's own),
   and the lines glide up to the next one. The first line starts at the top and the sung line
   walks down to the middle before the lines move; at the end the scroll stops and the last lines
   walk on down, as in Spotify's view (nothing below its last line but the credit). Spacers the
   height of the soft edge keep the first and last lines clear of it; they scroll with the lines
   (padding there would hold the area open past its row in a short window). */
.lyrics:not(.plain)::before { content: ''; flex: none; height: var(--edge, 0); margin-bottom: calc(var(--line, 18px) * -0.5); }
.lyrics:not(.plain)::after { content: ''; flex: none; height: var(--edge, 0); margin-top: calc(var(--line, 18px) * -0.5); }
.mp[data-size="strip"]:not([data-scroll]) .lyrics::before, .mp[data-size="strip"]:not([data-scroll]) .lyrics::after { display: none; }
/* The lines run soft into the area's edges, not cut through their letters. */
.mp:not([data-size="strip"]) .lyrics:not(.plain), .mp[data-scroll] .lyrics:not(.plain) { --edge: min(18px, 12%);
  -webkit-mask-image: linear-gradient(transparent, #000 var(--edge), #000 calc(100% - var(--edge)), transparent);
  mask-image: linear-gradient(transparent, #000 var(--edge), #000 calc(100% - var(--edge)), transparent); }
/* The lines to come: the song's colour a little toward the ground, so the sung line (white, its
   unsung part in the song's colour) stands apart from them at the same size; still easy to read ahead. */
.line { flex: none; font-size: var(--line, 18px); line-height: 1.25; font-weight: 700; letter-spacing: -0.01em;
  color: color-mix(in srgb, var(--mark, #fff) 76%, var(--ground, #121212));
  overflow-wrap: anywhere; transition: color 0.1s ease-out, opacity 0.1s ease-out; }
/* Each part keeps its own characters in order; a line with right-to-left text in it (dir) aligns
   every part by its main line's direction, as the lyrics view does. */
.line > span { unicode-bidi: plaintext; text-align: match-parent; text-align: -webkit-match-parent; }
.line.past { color: rgba(255,255,255,0.7); opacity: 0.6; }
/* A line of synced lyrics is a place in the song: clicked, the song goes there (as in Spotify's lyrics view). */
.lyrics:not(.plain) .line { cursor: pointer; }
.lyrics:not(.plain) .line:not(.cur):hover { color: #fff; }
.lyrics .note { flex: none; font-size: 12px; line-height: 1.4; color: rgba(255,255,255,0.72); margin-bottom: 4px; }
.mp[data-size="strip"] .lyrics .note { display: none; }
.line.cur { color: #fff; }
.line .u { display: block; font-size: var(--under, 13px); line-height: 1.35; font-weight: 600; letter-spacing: 0; margin-top: 2px; opacity: 0.85; }
.line .u + .u { font-weight: 400; }
.mp[data-head="none"] .head { display: none; }
.mp[data-head="none"] { grid-template-rows: auto minmax(0, 1fr) auto auto; grid-template-areas: "where" "lyrics" "progress" "controls"; }
.msg-art { width: min(40%, 42vh); aspect-ratio: 1; border-radius: 6px; object-fit: cover; flex: none; box-shadow: 0 8px 24px rgba(0,0,0,0.5); }
.msg.media { flex-direction: row; align-items: center; gap: 16px; }
.msg.media .msg-words { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
/* A podcast's long title: four lines at most (Spotify's own bar gives it one). */
.msg.media .msg-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; line-clamp: 4; overflow: hidden; }
.msg-words { display: contents; }
.line .lit { color: #fff; }
.line.cur .unlit { color: var(--mark, rgba(255,255,255,0.6)); }
.lyrics.plain { color: #fff; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.35) transparent; }
.lyrics.plain::-webkit-scrollbar { display: initial; }
.lyrics.plain .line { color: #fff; }
.msg { grid-area: lyrics; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 8px; min-height: 0; }
.msg-title { font-size: var(--cur, 21px); line-height: 1.2; font-weight: 800; overflow-wrap: anywhere; }
.msg-text { font-size: max(13px, calc(var(--cur, 21px) * 0.62)); line-height: 1.4; color: rgba(255,255,255,0.72); }
.msg-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.mp .act { display: inline-flex; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 700; border: 1px solid rgba(255,255,255,0.7); color: #fff; text-decoration: none; }
.mp .act.primary { background: #fff; color: #000; border-color: #fff; }
.mp .act[aria-busy="true"] { opacity: 0.7; cursor: default; }
.progress { grid-area: progress; display: flex; align-items: center; gap: 8px; font-size: 12px; color: rgba(255,255,255,0.72); font-variant-numeric: tabular-nums; }
.progress span { min-width: 30px; }
.mp[data-empty] .progress { visibility: hidden; }
.progress span:last-child { text-align: right; }
.seek { -webkit-appearance: none; appearance: none; flex: 1; height: 12px; margin: 0; background: transparent; cursor: pointer; --p: 0%; }
.seek::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, #fff var(--p), rgba(255,255,255,0.3) var(--p)); }
.seek::-moz-range-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, #fff var(--p), rgba(255,255,255,0.3) var(--p)); }
.seek::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; margin-top: -4px; border-radius: 50%; background: #fff; opacity: 0; }
.seek::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: #fff; opacity: 0; }
.seek:hover::-webkit-slider-thumb, .seek:focus-visible::-webkit-slider-thumb { opacity: 1; }
.seek:hover::-moz-range-thumb, .seek:focus-visible::-moz-range-thumb { opacity: 1; }
.seek:hover::-webkit-slider-runnable-track { background: linear-gradient(90deg, #1ed760 var(--p), rgba(255,255,255,0.3) var(--p)); }
.seek:hover::-moz-range-track { background: linear-gradient(90deg, #1ed760 var(--p), rgba(255,255,255,0.3) var(--p)); }
.seek:disabled { cursor: default; }
/* The buttons keep their size and shape (the play button a circle) at any width: the gaps narrow
   first, down to 4px, then the spacer that keeps the play button in the middle. 182px: the four
   buttons and the spacer (large: 228px). */
.controls { grid-area: controls; display: flex; align-items: center; justify-content: center; gap: clamp(4px, calc((100% - 182px) / 4), 14px); }
.mp .ctl { flex: none; width: 36px; height: 36px; color: rgba(255,255,255,0.85); }
.mp .ctl:hover { color: #fff; }
.mp .ctl svg { width: 18px; height: 18px; }
.mp .ctl svg.skip { width: 22px; height: 22px; }
.mp .ctl.play { width: 38px; height: 38px; border-radius: 50%; background: #fff; color: #000; }
.mp .ctl.play svg { width: 16px; height: 16px; }
.mp .ctl.play:hover { transform: scale(1.04); }
.mp .ctl.like[aria-pressed="true"] { color: #1ed760; cursor: default; }
.mp .ctl:disabled, .mp .ctl[aria-disabled="true"]:not([aria-pressed="true"]) { opacity: 0.35; cursor: default; transform: none; }
.mp .spacer { flex: 0 1 36px; min-width: 0; }

/* Wide (a band along the screen's edge, or any window half as wide again as tall): on the left, as Spotify's Now Playing panel,
   the cover as big as the height leaves it, the song's name under it, then the controls; the lines
   down the rest, the whole height. An episode or an ad (no song row) keeps the stack: its
   picture and title fill the window better than half of it. */
.mp[data-shape="wide"][data-head="song"] { column-gap: 24px;
  grid-template-columns: clamp(220px, 26%, 300px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto auto auto;
  grid-template-areas: "head lyrics" "where lyrics" "progress lyrics" "controls lyrics"; }
.mp[data-shape="wide"][data-head="song"] .head { flex-direction: column; align-items: flex-start; justify-content: flex-end; gap: 8px; min-height: 0; }
.mp[data-shape="wide"][data-head="song"] .art { flex: 1 1 0; min-height: 0; width: auto; height: auto; max-width: 100%; max-height: 220px;
  aspect-ratio: 1; border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.35); }
.mp[data-shape="wide"][data-head="song"] .meta { width: 100%; }
.mp[data-shape="wide"] .controls { gap: clamp(4px, calc((100% - 182px) / 4), 8px); }
/* Large and wide: the same, the column and the cover bigger (largeColumn() in lines.ts). */
.mp[data-size="large"][data-shape="wide"][data-head="song"] { column-gap: 32px; grid-template-columns: clamp(240px, 30%, 360px) minmax(0, 1fr); }
.mp[data-size="large"][data-shape="wide"][data-head="song"] .art { width: auto; height: auto; max-height: 360px; border-radius: 8px; }
.mp[data-size="large"][data-shape="wide"] .controls { gap: clamp(4px, calc((100% - 228px) / 4), 12px); }

/* Large: every line, the one being sung kept in view; bigger letters and controls. */
.mp[data-size="large"] { padding: 20px 24px 20px; gap: 14px; }
.mp[data-size="large"] .art { width: 56px; height: 56px; }
.mp[data-size="large"] .title { font-size: 17px; }
.mp[data-size="large"] .sub { font-size: 14px; }
.mp[data-size="large"] .ctl { width: 44px; height: 44px; }
.mp[data-size="large"] .ctl svg { width: 22px; height: 22px; }
.mp[data-size="large"] .ctl svg.skip { width: 26px; height: 26px; }
.mp[data-size="large"] .ctl.play { width: 52px; height: 52px; }
.mp[data-size="large"] .ctl.play svg { width: 20px; height: 20px; }
.mp[data-size="large"] .spacer { flex-basis: 44px; }
.mp[data-size="large"] .controls { gap: clamp(4px, calc((100% - 228px) / 4), 14px); }

/* Strip: the line being sung, play and next; the song's place as a hairline along the bottom. */
.mp[data-size="strip"] { padding: 0 8px 3px 12px; gap: 12px; align-items: center;
  grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: minmax(0, 1fr);
  grid-template-areas: "head lyrics controls"; }
/* The cover grows with the strip's height (48 px at 90 px tall, 88 px from 160). */
.mp[data-size="strip"][data-narrow] .head { display: none; }
.mp[data-size="strip"][data-head="none"], .mp[data-size="strip"][data-narrow] { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "lyrics controls"; }
.mp[data-size="strip"] .art { width: clamp(40px, 55vh, 88px); height: clamp(40px, 55vh, 88px); border-radius: 6px; }
/* The window's height, not the lines' (unsynced lyrics scroll in it; a synced line stays centred). */
.mp[data-size="strip"] .lyrics { align-self: stretch; }
.mp[data-size="strip"]:not([data-scroll]) .lyrics:not(.plain) { justify-content: center; overflow: hidden; }
/* Scrolled by the listener (stripScroll()): every line, scrolled as in the other sizes, until 5 s
   after the last scroll; then the lines glide back to the sung one and the strip is one line again. */
/* One line at a time: the next one rises into its place, as the lines glide up in the other sizes. */
.mp[data-size="strip"]:not([data-scroll]) .lyrics:not(.plain) .line.cur { animation: sk-rise 0.3s cubic-bezier(0.2, 0.7, 0.2, 1); }
@keyframes sk-rise { from { transform: translateY(70%); } to { transform: none; } }
.mp[data-size="strip"] .meta, .mp[data-size="strip"] .where, .mp[data-size="strip"] .progress span,
.mp[data-size="strip"] .like, .mp[data-size="strip"] .prev, .mp[data-size="strip"] .spacer { display: none; }
.mp[data-size="strip"] .controls { gap: 4px; }

/* The sung line's second line beneath only where the strip has the height for it (fit()). */
.mp[data-size="strip"]:not([data-scroll]) .line.cur:not(.whole) .u + .u { display: none; }
.mp[data-size="strip"]:not([data-scroll]) .lyrics:not(.plain) .line:not(.cur):not(.next) { display: none; }
/* The next line beneath the sung one when the strip has the height for both (fit()), its main
   line only, in the colour of the lines to come; it rises in as the sung line does (a keyframes
   name of its own, so the sung line's rise starts again when it takes its place). */
.mp[data-size="strip"]:not([data-scroll]) .lyrics:not(.plain) .line.next .u { display: none; }
.mp[data-size="strip"]:not([data-scroll]) .lyrics:not(.plain) .line.next { animation: sk-rise-next 0.3s cubic-bezier(0.2, 0.7, 0.2, 1); }
@keyframes sk-rise-next { from { transform: translateY(70%); opacity: 0; } to { transform: none; opacity: 1; } }
.mp[data-size="strip"] .msg-text { display: none; }
/* An ad's or episode's second line says what it is ("Advertisement • 1 of 2"): kept. */
.mp[data-size="strip"][data-head="none"]:not([data-empty]) .msg-text { display: block; font-size: 12px; }
.mp[data-size="strip"] .msg-art { display: none; }
.mp[data-size="strip"] .progress { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; }
.mp[data-size="strip"] .seek { height: 3px; }
.mp[data-size="strip"] .seek::-webkit-slider-runnable-track { height: 3px; border-radius: 0; }
.mp[data-size="strip"] .seek::-moz-range-track { height: 3px; border-radius: 0; }
@media (prefers-reduced-motion: reduce) { .mp, .line { transition: none; } .mp .line.cur, .mp .line.next { animation: none !important; } }
`;

/** Our own windows: the page's handler for Spotify's mini player leaves them alone. */
const ours = new WeakSet<Window>();
let opening = false;
export const isOurWindow = (w: Window) => opening || ours.has(w);

export class MiniPlayer {
  private w: Window | null = null;
  private el!: Record<'root' | 'art' | 'title' | 'sub' | 'where' | 'lyrics' | 'msg' | 'pos' | 'dur' | 'seek' | 'play' | 'prev' | 'next' | 'like', HTMLElement>;
  private lyricsKey = '';
  private noticeKey = '';
  private lineEls: HTMLElement[] = [];
  private current = -2;
  /** The current line's parts, for the sweep: their elements and texts. */
  private sweepParts: { el: HTMLElement; text: string }[] = [];
  private lit = -1;
  /** The letter sizes and the window size they were set for. */
  private typeKey = '';
  /** Play or pause pressed while the music plays on another device: what it should now be. */
  private expect: { playing: boolean; until: number } | null = null;
  /** Whether the song last played in this tab (see place()). */
  private here = true;
  private bar: BarState | null = null;
  /** Spotify's position as last read, and when it last moved: it moves while the song plays on another device. */
  private barPos: { ms: number | null; movedAt: number } = { ms: null, movedAt: 0 };
  private dragging = false;
  private userScrollAt = 0;
  /** Strip: where the sung line sat in the strip (px from the lines' top), kept for the glide back. */
  private stripTop = 0;
  private leaving = false;
  /** Podcast: 15 seconds back and forward in place of previous and next. */
  private skip = false;
  /** Where the listener just moved the song to, and when. */
  private jump: { ms: number; at: number } | null = null;
  /** What was last seen of the song whose lines are shown (see betweenSongs). */
  private seen = songSeen();
  /** The lines shown are the last song's: left as they were (see stale()). */
  private held = false;
  private frame = 0;
  private tick: number | undefined;
  private listeners = new Set<(open: boolean) => void>();

  constructor(private src: MiniSource) {}

  get isOpen() {
    return !!this.w;
  }

  onToggle(fn: (open: boolean) => void) {
    this.listeners.add(fn);
  }

  /** Opens or closes the window. Needs a click or key press (the browser's rule for opening one). */
  async toggle(): Promise<void> {
    if (this.w) return this.close();
    const api = pipApi();
    // Already opening (a double click, or the button and the shortcut together): one window.
    if (!api || opening) return;
    // Another picture-in-picture window of this page (only one at a time): ours replaces it.
    opening = true;
    let w: Window;
    try {
      w = await api.requestWindow({ width: 380, height: 300 });
    } catch {
      return;
    } finally {
      opening = false;
    }
    ours.add(w);
    this.w = w;
    this.build(w);
    w.addEventListener('pagehide', () => this.closed(w), { once: true });
    for (const fn of this.listeners) fn(true);
  }

  close() {
    const w = this.w;
    if (!w) return;
    w.close();
    this.closed(w);
  }

  private closed(w: Window) {
    if (this.w !== w) return;
    this.w = null;
    w.clearInterval(this.tick);
    w.cancelAnimationFrame(this.frame);
    // A new window starts from nothing: its letter sizes, lines and message are set afresh.
    this.lyricsKey = this.noticeKey = this.typeKey = '';
    this.lineEls = [];
    this.current = -2;
    this.here = true;
    this.skip = false;
    this.jump = null;
    this.dragging = false;
    this.expect = null;
    this.barPos = { ms: null, movedAt: 0 };
    for (const fn of this.listeners) fn(false);
  }

  /** Something changed on the page (lines, translations, settings): drawn now, not at the next tick. */
  refresh() {
    if (this.w) this.update();
  }

  private build(w: Window) {
    const doc = w.document;
    doc.title = 'Singable';
    // Spotify's page sets up whichever such window is open as its own Miniplayer's when its own
    // closes (seen 2026-12-21: its title, classes and scripts, all scoped to its own markup):
    // ours keeps its name.
    new (w as Window & typeof globalThis).MutationObserver(() => {
      if (doc.title !== 'Singable') doc.title = 'Singable';
    }).observe(doc.head, { childList: true, subtree: true, characterData: true });
    // Spotify's stylesheets, for its letters (SpotifyMixUI is declared there).
    for (const s of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) doc.head.append(s.cloneNode(true));
    const style = doc.createElement('style');
    style.textContent = css(getComputedStyle(document.body).fontFamily || 'sans-serif');
    doc.head.append(style);
    doc.documentElement.lang = document.documentElement.lang;
    const btn = (cls: string, name: keyof typeof ICONS) => {
      const b = h(doc, 'button', `ctl ${cls}`, icon(doc, name));
      (b as HTMLButtonElement).type = 'button';
      return b;
    };
    const art = h(doc, 'img', 'art');
    art.setAttribute('alt', '');
    art.setAttribute('src', '');
    const seekBar = h(doc, 'input', 'seek') as HTMLInputElement;
    Object.assign(seekBar, { type: 'range', min: '0', max: '1', step: '1000', value: '0' });
    const where = h(doc, 'div', 'where', icon(doc, 'elsewhere'), h(doc, 'span', '', t('miniElsewhere')));
    where.hidden = true;
    const msg = h(doc, 'div', 'msg');
    msg.hidden = true;
    const like = btn('like', 'like');
    like.setAttribute('aria-pressed', 'false');
    const spacer = h(doc, 'span', 'spacer');
    spacer.setAttribute('aria-hidden', 'true');
    this.el = {
      root: h(doc, 'div', 'mp'), art, title: h(doc, 'div', 'title'), sub: h(doc, 'div', 'sub'), where, lyrics: h(doc, 'div', 'lyrics'), msg,
      pos: h(doc, 'span', 'pos', '0:00'), dur: h(doc, 'span', 'dur', '0:00'), seek: seekBar, play: btn('play', 'play'), prev: btn('prev', 'prev'), next: btn('next', 'next'), like,
    };
    const e = this.el;
    e.root.dataset.size = 'compact';
    e.root.append(
      h(doc, 'div', 'head', art, h(doc, 'div', 'meta', e.title, e.sub)),
      where, e.lyrics, msg,
      h(doc, 'div', 'progress', e.pos, seekBar, e.dur),
      h(doc, 'div', 'controls', like, e.prev, e.play, e.next, spacer),
    );
    doc.body.replaceChildren(e.root);
    this.el.prev.setAttribute('aria-label', t('miniPrevious'));
    this.el.next.setAttribute('aria-label', t('miniNext'));
    this.el.seek.setAttribute('aria-label', t('miniPosition'));
    // Spotify's buttons do the work: what they allow (an ad's limits) is what these allow.
    this.el.play.addEventListener('click', () => this.playPause());
    this.el.prev.addEventListener('click', () => { press(this.skip ? 'back15' : 'prev'); this.soon(); });
    this.el.next.addEventListener('click', () => { press(this.skip ? 'fwd15' : 'next'); this.soon(); });
    this.el.like.addEventListener('click', () => { press('like'); this.soon(); });
    const range = this.el.seek as HTMLInputElement;
    range.addEventListener('input', () => {
      this.dragging = true;
      this.el.pos.textContent = clockText(Number(range.value));
      range.style.setProperty('--p', `${(Number(range.value) / Number(range.max)) * 100}%`);
    });
    range.addEventListener('change', () => {
      this.dragging = false;
      this.jumpTo(Number(range.value));
      this.soon();
    });
    // Scrolled by the listener: left where they put it for a while.
    for (const type of ['wheel', 'touchmove', 'keydown'] as const) this.el.lyrics.addEventListener(type, () => { this.userScrollAt = Date.now(); }, { passive: true });
    this.el.lyrics.addEventListener('wheel', (e) => this.stripScroll(e), { passive: false });
    this.el.lyrics.addEventListener('touchstart', (e) => this.stripScroll(e), { passive: true });
    w.addEventListener('keydown', (e) => {
      if (e.code === 'KeyM' && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); this.close(); return; }
      const tgt = e.target as HTMLElement | null;
      if (e.code === 'Space' && !e.repeat && !(tgt && /^(BUTTON|INPUT|A)$/.test(tgt.tagName))) { e.preventDefault(); this.playPause(); return; }
      // O / R / T, as in Spotify's lyrics view: while there are lines to change.
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || !this.lineEls.length) return;
      const mode = modeForKey(e);
      if (mode && !(tgt && /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName))) { e.preventDefault(); this.src.pick(mode); }
    });
    w.addEventListener('resize', () => this.update());
    // The window's own timer: Chrome slows a hidden tab's timers to one a minute when it plays no
    // sound (the music on another device), never those of a window on screen.
    w.clearInterval(this.tick);
    this.tick = w.setInterval(() => this.update(), 250);
    this.update();
  }

  /** Moves the song (Spotify's bar), and shows the new place now. */
  private jumpTo(ms: number) {
    if (seek(ms)) this.jump = { ms, at: Date.now() };
  }

  /** A press of Spotify's button shows on it a moment later. */
  private soon() {
    setTimeout(() => this.update(), 80);
    setTimeout(() => this.update(), 400);
  }

  private update() {
    const w = this.w;
    if (!w) return;
    const now = Date.now();
    const bar = readBar();
    this.bar = bar;
    if (bar.positionMs !== this.barPos.ms) this.barPos = { ms: bar.positionMs, movedAt: this.barPos.ms == null ? 0 : now };
    const clock = this.src.clock();
    // Not playing in this tab: on another device when Spotify says so, or its place moves.
    const moving = now - this.barPos.movedAt < 2500;
    // Only when Spotify says so: a podcast here has no clock of ours but its place moves too.
    const elsewhere = clock.ms == null && !bar.empty && bar.remote;
    // Pressed here for another device: the new state at once, until Spotify's place shows it.
    const expect = this.expect && now < this.expect.until ? this.expect.playing : null;
    const playing = bar.empty ? false : clock.ms != null ? clock.playing : expect ?? moving;
    let posMs = clock.ms ?? bar.positionMs ?? 0;
    // Just moved from here: the new place at once (the song's clock follows about half a second later).
    if (this.jump && now - this.jump.at < 1500) {
      const there = this.jump.ms + (playing ? now - this.jump.at : 0);
      if (Math.abs(posMs - there) > 400) posMs = there;
    } else this.jump = null;

    const size: MiniSize = sizeFor(w.innerWidth, w.innerHeight);
    if (this.el.root.dataset.size !== size) { this.el.root.dataset.size = size; this.current = -2; }
    const wide = isWide(size, w.innerWidth, w.innerHeight);
    if (this.el.root.dataset.shape !== (wide ? 'wide' : 'tall')) { this.el.root.dataset.shape = wide ? 'wide' : 'tall'; this.current = -2; }
    // A short window: the lines, not the song's name, get its height (the name is in Spotify's bar).
    const short = size === 'compact' && !wide && w.innerHeight < SHORT;
    // A narrow strip: the cover would leave the line a column a word or two wide (52 px at 240).
    const narrowStrip = size === 'strip' && w.innerWidth < NARROW_STRIP;
    const type = letterSizes(size, w.innerWidth, w.innerHeight, wide);
    const typeKey = `${type.cur}/${type.line}/${type.under}/${size}/${w.innerWidth}x${w.innerHeight}`;
    if (this.typeKey !== typeKey) {
      this.typeKey = typeKey;
      for (const [k, v] of Object.entries(type)) this.el.root.style.setProperty(`--${k}`, `${v}px`);
      this.current = -2;
    }
    const palette = bar.isTrack ? this.src.palette() : null;
    this.el.root.style.setProperty('--ground', palette?.ground ?? (bar.empty ? '#181818' : '#282828'));
    this.el.root.style.setProperty('--mark', palette?.mark ?? 'rgba(255,255,255,0.6)');

    // The song.
    setText(this.el.title, bar.empty ? '' : bar.title);
    setText(this.el.sub, bar.empty ? '' : bar.subtitle);
    if ((this.el.art as HTMLImageElement).getAttribute('src') !== bar.cover) (this.el.art as HTMLImageElement).setAttribute('src', bar.cover);
    this.el.where.hidden = !elsewhere;
    // Nothing playing, or not a song (an ad, an episode): the message takes the whole window.
    this.el.root.dataset.head = bar.empty || !bar.isTrack || short ? 'none' : 'song';
    this.el.root.toggleAttribute('data-narrow', narrowStrip);
    // Nothing chosen: no time to show (the row keeps its place, so nothing jumps when a song starts).
    this.el.root.toggleAttribute('data-empty', bar.empty);

    // The lines, or why there are none.
    const lyrics = bar.isTrack ? this.src.lyrics() : null;
    const notice = bar.isTrack && !lyrics ? this.src.notice() : null;
    this.drawLyrics(lyrics);
    this.drawMessage(bar, lyrics, notice);
    this.held = !!lyrics?.starts && betweenSongs(this.seen, lyrics.key, posMs, bar.durationMs, now, !!this.jump);
    if (lyrics?.starts && !this.held) this.place(lyrics, posMs, playing && clock.ms != null, clock.ms != null);

    // Controls: Spotify's own, as they stand.
    const range = this.el.seek as HTMLInputElement;
    const dur = bar.durationMs ?? 0;
    if (!this.dragging) {
      if (range.max !== String(dur || 1)) range.max = String(dur || 1);
      range.value = String(Math.min(posMs, dur));
      range.style.setProperty('--p', dur ? `${(Math.min(posMs, dur) / dur) * 100}%` : '0%');
      setText(this.el.pos, clockText(posMs));
    }
    setText(this.el.dur, clockText(dur));
    (range as HTMLInputElement).disabled = !bar.can.seek;
    const playLabel = playing ? t('miniPause') : t('miniPlay');
    if (this.el.play.getAttribute('aria-label') !== playLabel) {
      this.el.play.setAttribute('aria-label', playLabel);
      this.el.play.replaceChildren(icon(this.el.play.ownerDocument, playing ? 'pause' : 'play'));
    }
    setDisabled(this.el.play, !bar.can.play);
    // A podcast or an audiobook (Spotify shows 15 seconds back and forward for them): those in
    // the place of previous and next, as Spotify's phone app has them.
    const skip = !bar.isTrack && !!bar.skipLabels;
    if (skip !== this.skip) {
      this.skip = skip;
      const doc = this.el.prev.ownerDocument;
      this.el.prev.replaceChildren(skip ? skipIcon(doc, true) : icon(doc, 'prev'));
      this.el.next.replaceChildren(skip ? skipIcon(doc, false) : icon(doc, 'next'));
    }
    this.el.prev.setAttribute('aria-label', skip ? bar.skipLabels!.back : t('miniPrevious'));
    this.el.next.setAttribute('aria-label', skip ? bar.skipLabels!.fwd : t('miniNext'));
    setDisabled(this.el.prev, skip ? !bar.can.back15 : !bar.can.prev);
    setDisabled(this.el.next, skip ? !bar.can.fwd15 : !bar.can.next);
    const liked = bar.liked === true;
    if (this.el.like.getAttribute('aria-pressed') !== String(liked)) {
      this.el.like.setAttribute('aria-pressed', String(liked));
      this.el.like.replaceChildren(icon(this.el.like.ownerDocument, liked ? 'liked' : 'like'));
    }
    // Spotify's own words for it (an episode's is "Add to Your Episodes").
    this.el.like.setAttribute('aria-label', bar.likeLabel || (liked ? t('miniLiked') : t('miniLike')));
    // Liking only: a song already in Liked Songs is taken out in Spotify (the owner's call, 2026-12-20).
    setDisabled(this.el.like, bar.liked === null || (!liked && !bar.can.like), liked);
    this.el.like.style.visibility = bar.liked === null ? 'hidden' : '';

    // The sweep runs every frame while the song plays here and the line has word times: one loop,
    // so the last one is cancelled in the window that runs it (the page's own ids are other ones).
    w.cancelAnimationFrame(this.frame);
    if (playing && clock.ms != null && !this.held && lyrics?.words?.[this.current]?.length) this.frame = w.requestAnimationFrame(() => this.sweepFrame(lyrics));
  }

  private drawLyrics(lyrics: MiniLyrics | null) {
    const box = this.el.lyrics;
    box.hidden = !lyrics;
    const key = lyrics?.key ?? '';
    if (key === this.lyricsKey) return;
    this.lyricsKey = key;
    this.current = -2;
    this.lit = -1;
    box.classList.toggle('plain', !!lyrics && !lyrics.starts);
    box.replaceChildren();
    // A new song starts at its top (the last one may have been scrolled; compact can't scroll back).
    box.scrollTop = 0;
    this.userScrollAt = 0;
    // Unsynced: said so above them, as Spotify's lyrics view does (there's no sung line to follow).
    if (lyrics && !lyrics.starts) box.append(h(box.ownerDocument, 'div', 'note', t('miniUnsynced')));
    const starts = lyrics?.starts;
    this.lineEls = (lyrics?.lines ?? []).map((l, i) => {
      const el = box.ownerDocument.createElement('div');
      el.className = 'line';
      fill(el, l, false);
      if (starts) {
        el.addEventListener('click', () => {
          if (!this.bar?.can.seek) return;
          this.jumpTo(Math.max(0, starts[i]));
          this.userScrollAt = 0;
          this.soon();
        });
      }
      box.append(el);
      return el;
    });
    box.scrollTop = 0;
  }

  private drawMessage(bar: BarState, lyrics: MiniLyrics | null, notice: MiniNotice | null) {
    const msg = this.el.msg;
    let title = '';
    let text = '';
    let art = '';
    if (bar.empty) { title = t('miniNothing'); text = t('miniPickSong'); }
    // Not a song (an ad, an episode): what Spotify's player bar says of it, as it says it, with its picture.
    else if (!bar.isTrack) { title = bar.title; text = bar.title === bar.subtitle ? '' : bar.subtitle; art = bar.cover; }
    else if (!lyrics && notice) { title = t(notice.instrumental ? 'miniInstrumental' : 'miniNoLyrics'); text = notice.caption; }
    const actions = bar.isTrack && notice ? notice.actions : [];
    const key = `${title}\n${text}\n${art}\n${actions.map((a) => `${a.label}${a.primary ? '*' : ''}${a.busy ? '…' : ''}`).join('|')}`;
    msg.hidden = !title;
    if (key === this.noticeKey) return;
    this.noticeKey = key;
    const doc = msg.ownerDocument;
    msg.replaceChildren();
    msg.classList.toggle('media', !!art);
    if (!title) return;
    const words = h(doc, 'div', 'msg-words', h(doc, 'div', 'msg-title', title));
    if (art) {
      const img = h(doc, 'img', 'msg-art');
      img.setAttribute('alt', '');
      img.setAttribute('src', art);
      msg.append(img);
    }
    msg.append(words);
    if (text) words.append(h(doc, 'div', 'msg-text', text));
    if (actions.length) {
      const row = doc.createElement('div');
      row.className = 'msg-actions';
      for (const a of actions) {
        const b = doc.createElement(a.href ? 'a' : 'button');
        b.className = `act${a.primary ? ' primary' : ''}`;
        b.textContent = a.label;
        if (a.busy) b.setAttribute('aria-busy', 'true');
        if (a.href) {
          (b as HTMLAnchorElement).href = a.href;
          // Opened from Spotify's tab, as a tab beside it.
          b.addEventListener('click', (e) => { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); a.run?.(); });
        } else {
          (b as HTMLButtonElement).type = 'button';
          if (!a.busy) b.addEventListener('click', () => { a.run?.(); this.soon(); });
        }
        row.append(b);
      }
      words.append(row);
    }
  }

  /** Marks the line being sung, the ones either side, and keeps it in view on the large size. */
  /** here: the song plays in this tab, so its clock is exact enough to fill the line word by word. */
  private playPause() {
    if (!press('play')) return;
    // Another device answers late (its place shows the change in about 3 s): say it now.
    if (this.src.clock().ms == null) this.expect = { playing: this.el.play.getAttribute('aria-label') !== t('miniPause'), until: Date.now() + 3500 };
    this.soon();
  }

  private place(lyrics: MiniLyrics, ms: number, sweeping: boolean, here: boolean) {
    const j = lineAt(lyrics.starts!, ms, this.src.lead);
    if (j !== this.current || here !== this.here) {
      const before = this.current === j ? -1 : this.current;
      this.current = j;
      this.here = here;
      this.lit = -1;
      this.lineEls.forEach((el, i) => {
        el.classList.toggle('cur', i === j);
        el.classList.toggle('past', i < j);
      });
      if (this.lineEls[before]) fill(this.lineEls[before], lyrics.lines[before], false);
      const el = this.lineEls[j];
      // On another device Spotify's place moves a second at a time, late: the line lights whole.
      if (el) fill(el, lyrics.lines[j], here && !!lyrics.words?.[j]?.length);
      this.sweepParts = el ? [...el.querySelectorAll<HTMLElement>('[data-part]')].map((p) => ({ el: p, text: p.dataset.part! })) : [];
      this.follow(el ?? this.lineEls[0], before === -2);
      // Last: the store may answer at once with a redraw of the window (a translation pulled back).
      this.src.sung(j >= 0 ? j : null);
    }
    if (this.el.root.hasAttribute('data-scroll') && !this.leaving
      && (this.el.root.dataset.size !== 'strip' || Date.now() - this.userScrollAt > 5000)) this.leaveScroll();
    this.fit();
    if (!sweeping && here) {
      // Paused: the current line stays as far as it got.
      const words = lyrics.words?.[j];
      if (words?.length && this.lineEls[j]) this.sweepTo(sungShare(words, ms + this.src.lead));
    }
  }

  /**
   * Strip: one line at a time; a line too long for the window's height gets smaller letters,
   * down to a size still easy to read. The other sizes scroll, so every line keeps its size.
   */
  private fit() {
    const box = this.el.lyrics;
    for (const el of this.lineEls) if (el.style.fontSize) el.style.fontSize = '';
    const cur = this.lineEls[this.current];
    for (const el of this.lineEls) if (el !== cur) el.classList.remove('whole');
    if (this.el.root.dataset.size === 'strip' && !box.classList.contains('plain') && !this.el.root.hasAttribute('data-scroll') && cur) {
      // Every line beneath it first, as chosen, where they fit; then the next line, where it fits too.
      cur.classList.add('whole');
      if (cur.offsetHeight > box.clientHeight + 1) cur.classList.remove('whole');
      const start = parseFloat(getComputedStyle(cur).fontSize) || 18;
      for (let px = start - 1; px >= 14 && cur.offsetHeight > box.clientHeight + 1; px--) cur.style.fontSize = `${px}px`;
    }
    this.showNext(cur, box);
  }

  /**
   * Strip: the next line beneath the sung one, when both fit at their own size (before the first
   * line, the first one, what's coming).
   */
  private showNext(cur: HTMLElement | undefined, box: HTMLElement) {
    const strip = this.el.root.dataset.size === 'strip' && !box.classList.contains('plain') && !this.el.root.hasAttribute('data-scroll');
    const next = strip && this.current >= -1 && !cur?.style.fontSize ? this.lineEls[this.current + 1] : undefined;
    for (const el of this.lineEls) if (el !== next) el.classList.remove('next');
    if (!next) return;
    // Added where it isn't yet (left alone where it is, so its rise isn't started again); taken
    // off at once if the two don't fit, before anything is drawn.
    next.classList.add('next');
    const gap = cur ? parseFloat(getComputedStyle(box).rowGap) || 0 : 0;
    if ((cur?.offsetHeight ?? 0) + gap + next.offsetHeight > box.clientHeight + 1) next.classList.remove('next');
  }

  /**
   * Strip, scrolled: every line comes into it and scrolls as in the other sizes (the browser's own
   * scroll), the sung line staying where it was, so nothing jumps; the first wheel move is applied
   * here, the rest scroll by themselves.
   */
  private stripScroll(e: WheelEvent | TouchEvent) {
    const box = this.el.lyrics, root = this.el.root;
    if (root.dataset.size !== 'strip' || box.classList.contains('plain') || root.hasAttribute('data-scroll') || !this.lineEls.length) return;
    // By its type: the window is a page of its own, its events not the opener's WheelEvent.
    const wheel = e.type === 'wheel' ? e as WheelEvent : null;
    if (wheel && !wheel.deltaY) return;
    const cur = this.lineEls[this.current] ?? this.lineEls[0];
    this.stripTop = cur.getBoundingClientRect().top - box.getBoundingClientRect().top;
    root.setAttribute('data-scroll', '');
    this.fit();
    box.scrollTop = cur.offsetTop - box.offsetTop - this.stripTop;
    if (wheel) {
      wheel.preventDefault();
      box.scrollTop += wheel.deltaMode === 1 ? wheel.deltaY * 40 : wheel.deltaY;
    }
  }

  /** Strip: the lines glide back to the sung one, where it sits in the strip, and it's one line again. */
  private leaveScroll() {
    const box = this.el.lyrics, root = this.el.root;
    const cur = this.lineEls[this.current];
    const done = () => { root.removeAttribute('data-scroll'); box.scrollTop = 0; this.fit(); };
    if (root.dataset.size !== 'strip' || !cur || this.w?.matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
    this.leaving = true;
    box.scrollTo({ top: cur.offsetTop - box.offsetTop - this.stripTop, behavior: 'smooth' });
    setTimeout(() => {
      this.leaving = false;
      // Scrolled again meanwhile: left as it is.
      if (Date.now() - this.userScrollAt > 5000 || root.dataset.size !== 'strip') done();
    }, 450);
  }

  /**
   * As Spotify's lyrics view: the sung line to the middle of the lines' area (never above the
   * first line), on the browser's own smooth scroll, which Spotify's uses too. A listener's own
   * scroll stops it, and leaves the lines where they put them for a while.
   */
  private follow(el: HTMLElement | undefined, jump = false) {
    if (!el || this.el.root.dataset.size === 'strip' || Date.now() - this.userScrollAt < 5000) return;
    const box = this.el.lyrics;
    // Both measured from the window's top: the line's middle goes to the area's middle.
    const mid = el.offsetTop - box.offsetTop + el.offsetHeight / 2 - box.clientHeight / 2;
    const to = Math.round(Math.max(0, Math.min(mid, box.scrollHeight - box.clientHeight)));
    if (Math.abs(to - box.scrollTop) < 1) return;
    const reduce = this.w?.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // A line change glides there; a size change (everything moved) jumps, and so does a move of
    // more than the area's height (a seek, a song starting again): a long glide is only a blur.
    const far = Math.abs(to - box.scrollTop) > box.clientHeight;
    box.scrollTo({ top: to, behavior: reduce || jump || far ? 'instant' : 'smooth' });
  }

  private sweepFrame(lyrics: MiniLyrics) {
    const w = this.w;
    if (!w || lyrics.key !== this.lyricsKey) return;
    const clock = this.src.clock();
    if (clock.ms == null || !clock.playing) return;
    const j = lineAt(lyrics.starts ?? [], clock.ms, this.src.lead);
    if (j !== this.current) return this.update();
    const words = lyrics.words?.[j];
    if (!words?.length) return;
    this.sweepTo(sungShare(words, clock.ms + this.src.lead));
    this.frame = w.requestAnimationFrame(() => this.sweepFrame(lyrics));
  }

  /** Lights the current line's parts up to share `p`, letter by letter. */
  private sweepTo(p: number) {
    const key = Math.round(p * 1000);
    if (key === this.lit) return;
    this.lit = key;
    for (const part of this.sweepParts) {
      const n = litLength(part.text, p);
      const [lit, unlit] = part.el.children as unknown as [HTMLElement, HTMLElement];
      if (lit.textContent!.length !== n) {
        lit.textContent = part.text.slice(0, n);
        unlit.textContent = part.text.slice(n);
      }
    }
  }
}

/**
 * A line's parts: its main line and those beneath, each in a lit and an unlit half. `swept`:
 * the line being sung, with word times: the unlit half is dimmed until the sweep reaches it.
 */
function fill(el: HTMLElement, line: MiniLine, swept: boolean) {
  const doc = el.ownerDocument;
  el.replaceChildren();
  if (line.dir) el.dir = line.dir;
  else el.removeAttribute('dir');
  const part = (text: string, cls: string | null) => {
    const span = doc.createElement('span');
    if (cls) span.className = cls;
    span.dataset.part = text;
    const lit = doc.createElement('span');
    lit.className = 'lit';
    const unlit = doc.createElement('span');
    unlit.className = 'unlit';
    unlit.textContent = text;
    span.append(lit, unlit);
    return span;
  };
  el.append(part(line.main, null));
  for (const u of line.under) el.append(part(u, 'u'));
  // Unswept (no word times, or not the line being sung): the line's own colour throughout.
  if (!swept) for (const s of el.querySelectorAll<HTMLElement>('.unlit')) s.className = '';
}

function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

function setDisabled(el: HTMLElement, off: boolean, pressedOnly = false) {
  const b = el as HTMLButtonElement;
  // A pressed switch (liked) stays focusable and says so; it just does nothing more.
  if (pressedOnly) {
    b.disabled = false;
    b.setAttribute('aria-disabled', 'true');
    return;
  }
  b.removeAttribute('aria-disabled');
  if (b.disabled !== off) b.disabled = off;
}
