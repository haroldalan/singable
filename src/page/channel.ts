// window.postMessage channel between the page script (MAIN world) and the content script
// (isolated world). Both start at document_start in either order, so each side announces
// itself and the page holds its messages until the content script has answered.
import type { LyricsCredit, TimedWord } from '../shared/types';
import type { TrackMeta } from '../shared/types';

export const TAG = 'spotify-karaoke-next';

/** Every report the page script makes, and what it carries. A new one needs a check in validate.ts (EVENT_OK) to compile. */
export interface PageEvents {
  meta: TrackMeta;
  /** `kind` is absent from a page script older than 4.0 still running in a tab: Spotify's own lyrics. */
  /** shown: for a restored copy that matches Spotify's romanized lines one for one, those lines. */
  lyrics: { id: string; lines: string[]; language: string | null; source: string; kind?: LyricsKind; shown?: string[]; credit?: LyricsCredit; times?: number[]; words?: TimedWord[][] };
  missing: { id: string; found: boolean };
  error: string;
  alive: null;
  /**
   * Where the song is, from the media element playing it: `ms` at `at` (Date.now()), moving at
   * `rate` while `playing`. Sent on play, pause, seek and the element's own time updates.
   */
  clock: { ms: number; playing: boolean; rate: number; at: number };
}

export type Up =
  | { tag: typeof TAG; dir: 'up'; kind: 'hello' }
  | { tag: typeof TAG; dir: 'up'; kind: 'event'; type: string; data: unknown }
  | { tag: typeof TAG; dir: 'up'; kind: 'call'; id: number; type: string; data: unknown };

export type Down =
  | { tag: typeof TAG; dir: 'down'; kind: 'ready'; data: PageConfig }
  | { tag: typeof TAG; dir: 'down'; kind: 'config'; data: PageConfig }
  | { tag: typeof TAG; dir: 'down'; kind: 'reply'; id: number; data: unknown }
  /** Load a song's lyrics as Spotify last asked for some (the mini player, when Spotify hasn't). */
  | { tag: typeof TAG; dir: 'down'; kind: 'load-lyrics'; data: { id: string } };

/** What the page script needs to know from the extension. */
export interface PageConfig {
  /** Tracks the listener sent back to Spotify ("Not this song"): leave them as Spotify has them. */
  spotifyOnly: string[];
  /** Dev kit only: Spotify's synced lyrics replaced by Unison's own lines and timing, untouched. */
  unisonOnly?: boolean;
}

/** Where a song's lyrics on screen came from. */
export type LyricsKind = 'spotify' | 'found' | 'restored' | 'upgraded';

export function isUp(data: unknown): data is Up {
  return !!data && (data as Up).tag === TAG && (data as Up).dir === 'up';
}

export function isDown(data: unknown): data is Down {
  return !!data && (data as Down).tag === TAG && (data as Down).dir === 'down';
}
