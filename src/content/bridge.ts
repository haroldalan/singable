// The content script's end of the page channel: answers the page script's calls and
// passes its reports on.
import type { LyricsCredit, TimedWord } from '../shared/types';
import { TAG, isUp, type Down, type LyricsKind, type PageConfig, type PageEvents, type Up } from '../page/channel';
import type { FoundLyrics, NativeResult, TrackMeta } from '../shared/types';
import { EVENT_OK, isNativeRequest, isTrackMeta } from '../shared/validate';

export interface BridgeHandlers {
  findLyrics(meta: TrackMeta): Promise<FoundLyrics | null>;
  restoreNative(req: { meta: TrackMeta; lines: string[]; times: number[]; synced: boolean }): Promise<NativeResult | null>;
  /** Dev kit builds only: Unison's own copy of a song (PageConfig.unisonOnly). */
  unisonLyrics?(meta: TrackMeta): Promise<FoundLyrics | null>;
  onMeta(meta: TrackMeta): void;
  onLyrics(l: { id: string; lines: string[]; language: string | null; source: string; kind: LyricsKind; shown?: string[]; credit?: LyricsCredit; times?: number[]; words?: TimedWord[][] }): void;
  /** Spotify had no lyrics for a song and asked for them: whether we found any. */
  onMissing(m: { id: string; found: boolean }): void;
  onError(message: string): void;
  /** The page script is running in this page (before any song went by). */
  onAlive?(): void;
  /** Where the song is, exactly (PageEvents.clock). */
  onClock?(c: PageEvents['clock']): void;
}

export class Bridge {
  private config: PageConfig;

  constructor(private h: BridgeHandlers, config: PageConfig) {
    this.config = config;
    window.addEventListener('message', this.onMessage);
    // In case the page script started first and said hello before we listened.
    this.send({ tag: TAG, dir: 'down', kind: 'ready', data: this.config });
  }

  private onMessage = (e: MessageEvent) => {
    if (e.source !== window || !isUp(e.data)) return;
    this.receive(e.data);
  };

  /** Stops listening to the page. */
  dispose() {
    window.removeEventListener('message', this.onMessage);
  }

  /** Asks the page to load a song's lyrics (PageConfig's sibling, Down 'load-lyrics'). */
  loadLyrics(id: string) {
    this.send({ tag: TAG, dir: 'down', kind: 'load-lyrics', data: { id } });
  }

  setConfig(config: PageConfig) {
    this.config = config;
    this.send({ tag: TAG, dir: 'down', kind: 'config', data: config });
  }

  private deliver: { [K in keyof PageEvents]: (data: PageEvents[K]) => void } = {
    meta: (d) => this.h.onMeta(d),
    lyrics: (d) => this.h.onLyrics({ ...d, kind: d.kind ?? 'spotify' }),
    missing: (d) => this.h.onMissing(d),
    error: (d) => this.h.onError(d),
    alive: () => this.h.onAlive?.(),
    clock: (d) => this.h.onClock?.(d),
  };

  private send(msg: Down) {
    window.postMessage(msg, window.location.origin);
  }

  private receive(msg: Up) {
    if (msg.kind === 'hello') {
      this.send({ tag: TAG, dir: 'down', kind: 'ready', data: this.config });
    } else if (msg.kind === 'event') {
      // Only reports that pass their check (validate.ts) reach the extension; the rest are dropped.
      const type = msg.type as keyof PageEvents;
      if (!Object.hasOwn(EVENT_OK, type) || !EVENT_OK[type](msg.data)) return;
      (this.deliver[type] as (data: unknown) => void)(msg.data);
    } else if (msg.kind === 'call' && msg.type === 'unisonLyrics' && this.h.unisonLyrics) {
      (isTrackMeta(msg.data) ? this.h.unisonLyrics(msg.data) : Promise.resolve(null)).then(
        (v) => this.send({ tag: TAG, dir: 'down', kind: 'reply', id: msg.id, data: v }),
        () => this.send({ tag: TAG, dir: 'down', kind: 'reply', id: msg.id, data: null }),
      );
    } else if (msg.kind === 'call' && (msg.type === 'findLyrics' || msg.type === 'restoreNative')) {
      // Only well-formed requests reach the background; anything else is answered with null.
      const run =
        msg.type === 'findLyrics'
          ? isTrackMeta(msg.data) ? this.h.findLyrics(msg.data) : Promise.resolve(null)
          : isNativeRequest(msg.data) ? this.h.restoreNative(msg.data) : Promise.resolve(null);
      run.then(
        (v) => this.send({ tag: TAG, dir: 'down', kind: 'reply', id: msg.id, data: v }),
        () => this.send({ tag: TAG, dir: 'down', kind: 'reply', id: msg.id, data: null }),
      );
    }
  }
}
