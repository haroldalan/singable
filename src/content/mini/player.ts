// Spotify's player bar, read and pressed for the mini player. Everything the mini player
// controls goes through Spotify's own buttons: it does exactly what they do, an ad's limits
// included. Read by role and test id, never by label (Spotify writes its labels in the
// listener's language).

const BAR = '[data-testid="now-playing-bar"]';
const PLAY = '[data-testid="control-button-playpause"]';
const PREV = '[data-testid="control-button-skip-back"]';
const NEXT = '[data-testid="control-button-skip-forward"]';
const BACK15 = '[data-testid="control-button-seek-back-15"]';
const FWD15 = '[data-testid="control-button-seek-forward-15"]';
const RANGE = '[data-testid="playback-progressbar"] input[type="range"]';

export interface BarState {
  /** Nothing in the player bar (no song chosen yet). */
  empty: boolean;
  title: string;
  /** The line under the title: the artists, or what Spotify writes there (an ad's). */
  subtitle: string;
  cover: string;
  /** Spotify's position and length, in ms (its progress bar), when it shows them. */
  positionMs: number | null;
  durationMs: number | null;
  can: { play: boolean; prev: boolean; next: boolean; seek: boolean; like: boolean; back15: boolean; fwd15: boolean };
  /** In Liked Songs (Spotify's button says so), null when the button isn't there. */
  liked: boolean | null;
  /** What Spotify's like button says (in the listener's language): an episode's is "Add to Your Episodes". */
  likeLabel: string;
  /** Spotify's labels for its 15 seconds back and forward buttons (a podcast's), when they're there. */
  skipLabels: { back: string; fwd: string } | null;
  /** A track (its title links to an album); false for an ad, an episode or anything else. */
  isTrack: boolean;
  /** Spotify's green "Playing on …" bar is up: the music plays on another device. */
  remote: boolean;
}

function enabled(el: Element | null): boolean {
  return !!el && !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';
}

/** The "Add to Liked Songs" button: the first switch in the bar before the play controls. */
function likeButton(doc: Document): HTMLButtonElement | null {
  const bar = doc.querySelector(BAR);
  const play = bar?.querySelector(PLAY);
  if (!bar || !play) return null;
  for (const b of bar.querySelectorAll<HTMLButtonElement>('button[aria-checked]')) {
    if (b.compareDocumentPosition(play) & Node.DOCUMENT_POSITION_FOLLOWING && !b.closest(PLAY)) return b;
  }
  return null;
}

export function readBar(doc: Document = document): BarState {
  const bar = doc.querySelector(BAR);
  const link = bar?.querySelector<HTMLAnchorElement>('[data-testid="context-item-link"]');
  // An ad has no song link: its title is a link of its own, and its subtitle says it is an ad
  // ("Advertisement • 1 of 2", in the listener's language). Seen live 2026-12-20.
  const adLink = bar?.querySelector<HTMLAnchorElement>('[data-testid="ad-link"]');
  const adSubtitle = bar?.querySelector('[data-testid="context-item-info-ad-subtitle"]')?.textContent?.trim() ?? '';
  const title = link?.textContent?.trim() || adLink?.textContent?.trim() || '';
  // The song's details: the nearest part of the bar around its title that names its artists.
  // (A podcast's is "now-playing-widget-v2", and names its show: seen 2026-12-20.)
  const NAMES = 'a[href*="/artist/"], a[href*="/show/"]';
  let info: Element | null = link?.closest('[data-testid^="now-playing-widget"]') ?? null;
  for (let p = link?.parentElement, i = 0; !info && p && p !== bar && i < 8; p = p.parentElement, i++) {
    if (p.querySelector(NAMES)) info = p;
  }
  const subtitle = adSubtitle || [...(info?.querySelectorAll(NAMES) ?? [])].map((a) => a.textContent?.trim()).filter(Boolean).join(', ') ||
    (info?.querySelector('[data-testid="context-item-info-subtitles"]')?.textContent?.trim() ?? '');
  const range = doc.querySelector<HTMLInputElement>(RANGE);
  const max = range ? Number(range.max) : NaN;
  // The bar's drawn length moves smoothly; the slider's value only every 5 s on another device
  // (seen 2026-12-20), so the drawn length is the place when it is there.
  const drawn = bar?.querySelector<HTMLElement>('[data-testid="playback-progressbar"] [style*="--progress-bar-transform"]');
  const share = parseFloat(drawn?.style.getPropertyValue('--progress-bar-transform') ?? '');
  const val = Number.isFinite(share) && max > 0 ? Math.round((share / 100) * max) : range ? Number(range.value) : NaN;
  const like = likeButton(doc);
  const back15 = doc.querySelector(BACK15);
  const fwd15 = doc.querySelector(FWD15);
  const durationMs = Number.isFinite(max) && max > 0 ? max : null;
  return {
    // Nothing in the player bar: no title of any kind and nothing with a length.
    empty: !title && !adSubtitle && !durationMs,
    title: title || adSubtitle,
    subtitle,
    cover: bar?.querySelector<HTMLImageElement>('[data-testid="cover-art-image"]')?.src ?? '',
    positionMs: Number.isFinite(val) && max > 0 ? val : null,
    durationMs,
    can: {
      play: enabled(doc.querySelector(PLAY)),
      prev: enabled(doc.querySelector(PREV)),
      next: enabled(doc.querySelector(NEXT)),
      seek: !!range && !range.disabled && max > 0,
      like: enabled(like),
      back15: enabled(back15),
      fwd15: enabled(fwd15),
    },
    liked: like ? like.getAttribute('aria-checked') === 'true' : null,
    likeLabel: like?.getAttribute('aria-label') ?? '',
    skipLabels: back15 && fwd15 ? { back: back15.getAttribute('aria-label') ?? '', fwd: fwd15.getAttribute('aria-label') ?? '' } : null,
    // The design system's name for that green bar's colours (no test id; seen 2026-12-20).
    remote: !!bar?.querySelector('.encore-bright-accent-set'),
    isTrack: !adLink && !adSubtitle && /\/(album|track)\//.test(link?.getAttribute('href') ?? ''),
  };
}

export type Press = 'play' | 'prev' | 'next' | 'like' | 'back15' | 'fwd15';

/** Presses Spotify's own button. Liking only: a song already in Liked Songs is left as it is. */
export function press(which: Press, doc: Document = document): boolean {
  if (which === 'like') {
    const b = likeButton(doc);
    if (!b || b.getAttribute('aria-checked') === 'true' || !enabled(b)) return false;
    b.click();
    return true;
  }
  const b = doc.querySelector<HTMLButtonElement>({ play: PLAY, prev: PREV, next: NEXT, back15: BACK15, fwd15: FWD15 }[which]);
  if (!enabled(b)) return false;
  b!.click();
  return true;
}

/** Moves the song to `ms` through Spotify's progress bar, as dragging it does. */
export function seek(ms: number, doc: Document = document): boolean {
  const range = doc.querySelector<HTMLInputElement>(RANGE);
  if (!range || range.disabled) return false;
  const win = doc.defaultView ?? window;
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')?.set;
  // Spotify's slider steps by 5 s (seen 2026-12-20): a value between steps would be rounded to
  // one, so the step is lifted while the place is set (a line's start, to the millisecond).
  const step = range.getAttribute('step');
  range.setAttribute('step', 'any');
  setter?.call(range, String(Math.round(Math.max(0, Math.min(Number(range.max), ms)))));
  range.dispatchEvent(new win.Event('input', { bubbles: true }));
  range.dispatchEvent(new win.Event('change', { bubbles: true }));
  if (step == null) range.removeAttribute('step');
  else range.setAttribute('step', step);
  return true;
}

/** Where our button goes: beside Spotify's full screen button, in the bar's right-hand controls. */
export function fullScreenButton(doc: Document = document): HTMLButtonElement | null {
  return doc.querySelector<HTMLButtonElement>(`${BAR} [data-testid="fullscreen-mode-button"]`) ??
    doc.querySelector<HTMLButtonElement>('[data-testid="fullscreen-mode-button"]');
}

/** The mini player's sign, a window with a smaller one in its corner: Spotify's own, path for path. */
export const MINI_ICON = ['M16 2.45c0-.8-.65-1.45-1.45-1.45H1.45C.65 1 0 1.65 0 2.45v11.1C0 14.35.65 15 1.45 15h5.557v-1.5H1.5v-11h13V7H16z', 'M15.25 9.007a.75.75 0 0 1 .75.75v4.493a.75.75 0 0 1-.75.75H9.325a.75.75 0 0 1-.75-.75V9.757a.75.75 0 0 1 .75-.75z'];

/**
 * Spotify's own buttons for its Miniplayer (2026-12-21): the one in its player bar, and "Open in
 * Miniplayer" over a video in the Now Playing view. Known by their sign, the same in every language.
 */
export function isSpotifyMiniButton(b: Element): boolean {
  if (b.matches('[data-testid="pip-toggle-button"]')) return true;
  const paths = [...b.querySelectorAll('svg path')].map((p) => p.getAttribute('d'));
  return paths.length === MINI_ICON.length && MINI_ICON.every((d, i) => paths[i] === d);
}

/**
 * A video playing (a video podcast, a music video), paused or not. Spotify plays one in a video
 * element of the page; a song's Canvas, the only other video it shows, always loops.
 */
export function videoPlaying(doc: Document = document): boolean {
  return [...doc.querySelectorAll('video')].some((v) => !v.loop && v.videoWidth > 0);
}
