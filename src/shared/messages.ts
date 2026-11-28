// The whole extension-internal protocol, content script -> background, in one table.
import type { AiResult, FoundLyrics, LyricsCredit, NativeResult, Processed, TimedWord, TrackMeta } from './types';
import type { Palette } from './palette';

export interface Api {
  /** Lyrics for a song Spotify has none for. null: nothing usable found. */
  findLyrics: (meta: TrackMeta) => FoundLyrics | null;
  /** The song's lyrics in its own script, when Spotify serves them romanized. */
  restoreNative: (req: { meta: TrackMeta; lines: string[]; times: number[]; synced: boolean }) => NativeResult | null;
  /** Word timing for lyrics without it, from Unison, per line (empty: that line has none). null: none. */
  wordTiming: (req: { meta: TrackMeta; lines: { startMs: number; text: string }[]; ownClock?: boolean }) => { words: TimedWord[][]; credit: LyricsCredit } | null;
  /** Dev kit: Unison's own copy of a song (unisonOnly), its lines, timing and credit. */
  unisonLyrics: (meta: TrackMeta) => FoundLyrics | null;
  /** "Search again" for one song: forgets earlier results and asks the sources now. */
  retryLyrics: (meta: TrackMeta) => FoundLyrics | null;
  /** Bytes stored on this device. */
  storage: (req: Record<string, never>) => { bytes: number };
  /** Removes every cached result (settings are kept). */
  clearCache: (req: Record<string, never>) => true;
  /** Whether each outside service is answering. */
  health: (req: Record<string, never>) => {
    sources: Partial<Record<'lrclib' | 'ytm' | 'unison' | 'google' | 'ai', { ok: boolean; at: number; detail?: string }>>;
    googleBlockedUntil: number;
  };
  /** Tracks known to have no lyrics anywhere, and which of them are instrumentals. */
  knownNoLyrics: (req: Record<string, never>) => { none: string[]; instrumental: string[] };
  /** Romanize and/or translate a song's lines. */
  process: (req: { lines: string[]; language?: string | null; romanize: boolean; translateTo: string | null }) => Processed;
  /** Whether the AI translation server already has this song (asked by fingerprint as its lyrics load; never queues it). */
  aiLookup: (req: { lines: string[]; language?: string | null; target: string }) => AiResult;
  /** The AI translation server's version of a song's translation (it replaces Google's). */
  aiTranslate: (req: { lines: string[]; language?: string | null; target: string }) => AiResult;
  /** Whether the AI translation server translates into this language, as far as this device knows (false once the server has said no). */
  aiServes: (req: { target: string }) => boolean;
  /** Get ready for a song in this language (Japanese: load the dictionary now). */
  warm: (req: { language: string }) => true;
  /** The song's colours in this Spotify tab (null: no song): its toolbar icon and popup take them. */
  songColours: (req: { palette: Palette | null }) => true;
  /** Diagnostics for the popup. */
  status: () => { version: string };
}

export type Method = keyof Api;
export type Params<M extends Method> = Parameters<Api[M]>[0];
export type Result<M extends Method> = ReturnType<Api[M]>;

export interface Request<M extends Method = Method> {
  sk: true;
  method: M;
  params: Params<M>;
}

export type Response<M extends Method = Method> = { ok: true; value: Result<M> } | { ok: false; error: string };

/** Content script / popup side. */
export async function call<M extends Method>(method: M, params: Params<M>): Promise<Result<M>> {
  const req: Request<M> = { sk: true, method, params };
  const res = (await chrome.runtime.sendMessage(req)) as Response<M> | undefined;
  if (!res) throw new Error(`no answer to ${method}`);
  if (!res.ok) throw new Error(res.error);
  return res.value;
}

type Handlers = { [M in Method]: (params: Params<M>, sender: chrome.runtime.MessageSender) => Promise<Result<M>> | Result<M> };

/** Background side. `heard`: told who sent each request (e.g. which tab is a Spotify tab). */
export function serve(handlers: Handlers, heard?: (sender: chrome.runtime.MessageSender) => void): void {
  chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
    const req = msg as Request | undefined;
    if (!req?.sk || typeof req.method !== 'string' || !Object.hasOwn(handlers, req.method)) return false;
    heard?.(sender);
    const fn = handlers[req.method] as (p: unknown, s: chrome.runtime.MessageSender) => unknown;
    Promise.resolve()
      .then(() => fn(req.params, sender))
      .then(
        (value) => sendResponse({ ok: true, value }),
        (e) => sendResponse({ ok: false, error: String(e?.message || e) }),
      );
    return true;
  });
}
