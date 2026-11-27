// The song's colours, for the toolbar icon and the popup (src/shared/palette.ts). Spotify sets
// the colours of a song's lyrics on the lyrics view as it opens it (--lyrics-color-background,
// --lyrics-color-inactive): when they are on the page they are used as they are, and kept for
// that cover, so the song keeps them once the lyrics are closed. Before that, the colours are
// taken from the cover in the player bar (Spotify's image server lets any page read it).
// Checked once a second: two reads of the page, nothing more unless the song changed.
import { coverPalette, readable, type Palette } from '../shared/palette';

const COVER = '[data-testid="now-playing-widget"] [data-testid="cover-art-image"], [data-testid="now-playing-bar"] [data-testid="cover-art-image"]';

/** Spotify's lyric colours on the page now, made readable; null when the lyrics view isn't open. */
export function lyricColours(doc: Document): Palette | null {
  const el = doc.querySelector<HTMLElement>('[style*="--lyrics-color-background"]');
  if (!el) return null;
  const style = el.style;
  return readable(style.getPropertyValue('--lyrics-color-background'), style.getPropertyValue('--lyrics-color-inactive'));
}

async function fromCover(src: string): Promise<Palette | null> {
  try {
    const res = await fetch(src, { credentials: 'omit' });
    const bitmap = await createImageBitmap(await res.blob());
    const canvas = new OffscreenCanvas(24, 24);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0, 24, 24);
    bitmap.close();
    return coverPalette(ctx.getImageData(0, 0, 24, 24).data);
  } catch {
    return null;
  }
}

/**
 * Where the colours on screen came from, for the dev kit: Spotify's lyrics view, Spotify's
 * colours kept for this cover, the cover itself, or none. A change in Spotify's page that
 * stops its colours being found shows here as "cover" where "spotify" was expected.
 */
export interface ColourSource { from: 'spotify' | 'kept' | 'cover' | 'none'; palette: Palette | null; cover: string }
let lastSource: ColourSource = { from: 'none', palette: null, cover: '' };
export const colourSource = (): ColourSource => lastSource;

/** Calls `send` with the song's colours whenever they change (null: no song in the player). */
export function watchSongColours(doc: Document, send: (p: Palette | null) => void, signal: AbortSignal): void {
  /** Spotify's colours for a cover, once seen: they win over the ones read from the cover. */
  const spotifys = new Map<string, Palette>();
  /** The cover and Spotify's colours seen on the last check: a pair is kept only when two checks agree. */
  let seen = '';
  let last = '';
  let busy = false;
  const check = async () => {
    if (busy || signal.aborted) return;
    const cover = doc.querySelector<HTMLImageElement>(COVER)?.src ?? '';
    const lyric = lyricColours(doc);
    // As a song changes, the cover and the lyrics view can change a moment apart: a pair is
    // kept for the cover only once it has held for two checks, never the last song's colours
    // under the new cover.
    const now = lyric && cover ? `${cover}|${lyric.ground}|${lyric.mark}` : '';
    if (lyric && cover && now === seen && !spotifys.has(cover)) {
      spotifys.set(cover, lyric);
      if (spotifys.size > 200) spotifys.delete(spotifys.keys().next().value!);
    }
    seen = now;
    const known = lyric ?? (cover ? spotifys.get(cover) : undefined);
    const key = known ? `${cover}|${known.ground}|${known.mark}` : cover;
    if (key === last) return;
    busy = true;
    try {
      const p = known ?? (cover ? await fromCover(cover) : null);
      if (signal.aborted) return;
      last = key;
      lastSource = { from: lyric ? 'spotify' : known ? 'kept' : p ? 'cover' : 'none', palette: p, cover };
      send(p);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void check(), 1000);
  signal.addEventListener('abort', () => clearInterval(timer));
  void check();
}
