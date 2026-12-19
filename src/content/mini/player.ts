// Spotify's player bar, read and pressed for the mini player. Everything the mini player
// controls goes through Spotify's own buttons: it does exactly what they do, an ad's limits
// included. Read by role and test id, never by label (Spotify writes its labels in the
// listener's language).

const BAR = '[data-testid="now-playing-bar"]';
const PLAY = '[data-testid="control-button-playpause"]';
const PREV = '[data-testid="control-button-skip-back"]';
const NEXT = '[data-testid="control-button-skip-forward"]';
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
  can: { play: boolean; prev: boolean; next: boolean; seek: boolean; like: boolean };
  /** In Liked Songs (Spotify's button says so), null when the button isn't there. */
  liked: boolean | null;
  /** A track (its title links to an album); false for an ad, an episode or anything else. */
  isTrack: boolean;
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
  const title = link?.textContent?.trim() ?? '';
  // The song's details: the nearest part of the bar around its title that names its artists.
  let info: Element | null = link?.closest('[data-testid="now-playing-widget"]') ?? null;
  for (let p = link?.parentElement, i = 0; !info && p && p !== bar && i < 8; p = p.parentElement, i++) {
    if (p.querySelector('a[href*="/artist/"]')) info = p;
  }
  const subtitle = [...(info?.querySelectorAll('a[href*="/artist/"]') ?? [])].map((a) => a.textContent?.trim()).filter(Boolean).join(', ') ||
    (info?.querySelector('[data-testid="context-item-info-subtitles"]')?.textContent?.trim() ?? '');
  const range = doc.querySelector<HTMLInputElement>(RANGE);
  const max = range ? Number(range.max) : NaN;
  const val = range ? Number(range.value) : NaN;
  const like = likeButton(doc);
  return {
    empty: !title,
    title,
    subtitle,
    cover: bar?.querySelector<HTMLImageElement>('[data-testid="cover-art-image"]')?.src ?? '',
    positionMs: Number.isFinite(val) && max > 0 ? val : null,
    durationMs: Number.isFinite(max) && max > 0 ? max : null,
    can: {
      play: enabled(doc.querySelector(PLAY)),
      prev: enabled(doc.querySelector(PREV)),
      next: enabled(doc.querySelector(NEXT)),
      seek: !!range && !range.disabled && max > 0,
      like: enabled(like),
    },
    liked: like ? like.getAttribute('aria-checked') === 'true' : null,
    isTrack: /\/(album|track)\//.test(link?.getAttribute('href') ?? ''),
  };
}

export type Press = 'play' | 'prev' | 'next' | 'like';

/** Presses Spotify's own button. Liking only: a song already in Liked Songs is left as it is. */
export function press(which: Press, doc: Document = document): boolean {
  if (which === 'like') {
    const b = likeButton(doc);
    if (!b || b.getAttribute('aria-checked') === 'true' || !enabled(b)) return false;
    b.click();
    return true;
  }
  const b = doc.querySelector<HTMLButtonElement>(which === 'play' ? PLAY : which === 'prev' ? PREV : NEXT);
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
  setter?.call(range, String(Math.round(Math.max(0, Math.min(Number(range.max), ms)))));
  range.dispatchEvent(new win.Event('input', { bubbles: true }));
  range.dispatchEvent(new win.Event('change', { bubbles: true }));
  return true;
}

/** Where our button goes: beside Spotify's full screen button, in the bar's right-hand controls. */
export function fullScreenButton(doc: Document = document): HTMLButtonElement | null {
  return doc.querySelector<HTMLButtonElement>(`${BAR} [data-testid="fullscreen-mode-button"]`) ??
    doc.querySelector<HTMLButtonElement>('[data-testid="fullscreen-mode-button"]');
}
