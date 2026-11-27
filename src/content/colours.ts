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

/** Calls `send` with the song's colours whenever they change (null: no song in the player). */
export function watchSongColours(doc: Document, send: (p: Palette | null) => void, signal: AbortSignal): void {
  /** Spotify's colours for a cover, once seen: they win over the ones read from the cover. */
  const spotifys = new Map<string, Palette>();
  let last = '';
  let busy = false;
  const check = async () => {
    if (busy || signal.aborted) return;
    const cover = doc.querySelector<HTMLImageElement>(COVER)?.src ?? '';
    const lyric = lyricColours(doc);
    if (lyric && cover) {
      spotifys.set(cover, lyric);
      if (spotifys.size > 200) spotifys.delete(spotifys.keys().next().value!);
    }
    const known = lyric ?? (cover ? spotifys.get(cover) : undefined);
    const key = known ? `${cover}|${known.ground}|${known.mark}` : cover;
    if (key === last) return;
    busy = true;
    try {
      const p = known ?? (cover ? await fromCover(cover) : null);
      if (signal.aborted) return;
      last = key;
      send(p);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void check(), 1000);
  signal.addEventListener('abort', () => clearInterval(timer));
  void check();
}
