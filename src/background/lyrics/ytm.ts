// YouTube Music lyrics (licensed, usually LyricFind; timed to the release).
//
// search (web client: clean titles, artists and durations) -> next -> browse.
// Timed lyrics are only served to the Android app's client, so next/browse are asked as
// that client first, then as the web client for plain lyrics.
//
// YouTube refuses requests that carry an extension's Origin, and the Android client
// expects the app's User-Agent. ytmHeaderRules() sets both, for this extension's own
// background requests only (tabIds: none), never for the user's YouTube Music tabs.
// The user chose to keep this source on 2026-11-09, knowing it is unofficial.
import type { LyricLine, TrackMeta } from '../../shared/types';
import { bestMatch, isIsrc, isrcHit, parseClock } from './match';
import { tracked } from '../health';
import { cacheGet, cacheSet } from '../cache';
import { ANDROID_MARK, ensureHeaderRules, installHeaderRules } from '../net';

/** No request waits longer than this: a hung source must not hold a lyrics lookup. */
const TIMEOUT_MS = 10_000;
const timeout = () => (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(TIMEOUT_MS) } : {});

const BASE = 'https://music.youtube.com/youtubei/v1';
/** Used when the current version can't be read from YouTube Music's homepage. */
const WEB_VERSION_FALLBACK = '1.20251103.01.00';
const WEB_VERSION_TTL = 24 * 3600_000;
let webVersion: { value: string; at: number } | null = null;

/**
 * The web client's current version, read from YouTube Music's homepage once a day (kept in
 * storage: the service worker forgets its memory every 30 s or so, and the page is large).
 */
async function webClientVersion(fetchImpl: typeof fetch): Promise<string> {
  if (webVersion && Date.now() - webVersion.at < WEB_VERSION_TTL) return webVersion.value;
  const kept = fetchImpl === fetch ? await cacheGet<string>('ytm-web-version').catch(() => undefined) : undefined;
  if (kept) {
    webVersion = { value: kept, at: Date.now() };
    return kept;
  }
  let value = WEB_VERSION_FALLBACK;
  let read = false;
  try {
    const html = await (await fetchImpl('https://music.youtube.com/', { credentials: 'omit', ...timeout() })).text();
    const found = /"INNERTUBE_CLIENT_VERSION"\s*:\s*"([\d.]+)"/.exec(html)?.[1];
    if (found) {
      value = found;
      read = true;
    }
  } catch { /* fallback */ }
  webVersion = { value, at: Date.now() };
  if (read && fetchImpl === fetch) void cacheSet('ytm-web-version', value, WEB_VERSION_TTL).catch(() => {});
  return value;
}
const ANDROID = { client: { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50', hl: 'en', gl: 'US', osName: 'Android', osVersion: '12' } };
const SONGS_ONLY = 'EgWKAQIIAWAB';

type Json = Record<string, unknown>;
type Client = 'web' | 'android';

/** Session rules for declarativeNetRequest. Call at every service worker start. Kept for backwards compatibility. */
export async function ytmHeaderRules(): Promise<void> {
  await installHeaderRules();
}

function call(endpoint: string, body: Json, client: Client, fetchImpl: typeof fetch): Promise<Json> {
  return tracked('ytm', () => callUntracked(endpoint, body, client, fetchImpl));
}

async function callUntracked(endpoint: string, body: Json, client: Client, fetchImpl: typeof fetch): Promise<Json> {
  if (typeof chrome !== 'undefined' && fetchImpl === fetch) await ensureHeaderRules();
  const mark = client === 'android' ? `&${ANDROID_MARK}` : '';
  const res = await fetchImpl(`${BASE}/${endpoint}?prettyPrint=false${mark}`, {
    method: 'POST',
    // Never the listener's YouTube cookies: Chrome sends them to hosts the extension may reach
    // unless told not to, and these requests present themselves as another client (checked
    // live 2026-11-14: a cookie went out on search, next and browse).
    credentials: 'omit',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ context: client === 'android' ? ANDROID : { client: { clientName: 'WEB_REMIX', clientVersion: await webClientVersion(fetchImpl), hl: 'en', gl: 'US' } }, ...body }),
    ...timeout(),
  });
  if (!res.ok) throw new Error(`YouTube Music ${endpoint} (${client}) HTTP ${res.status}`);
  return (await res.json()) as Json;
}

function find(o: unknown, key: string, depth = 0): unknown {
  if (!o || typeof o !== 'object' || depth > 30) return undefined;
  const r = o as Json;
  if (key in r) return r[key];
  for (const k in r) {
    const f = find(r[k], key, depth + 1);
    if (f !== undefined) return f;
  }
  return undefined;
}

function findAll(o: unknown, key: string, out: unknown[] = [], depth = 0): unknown[] {
  if (!o || typeof o !== 'object' || depth > 30) return out;
  const r = o as Json;
  if (key in r) out.push(r[key]);
  for (const k in r) findAll(r[k], key, out, depth + 1);
  return out;
}

const runsText = (x: unknown) => ((x as { runs?: { text?: string }[] })?.runs ?? []).map((r) => r.text ?? '').join('');

export interface YtmSong { videoId: string; title: string; artist: string; durationS: number | null }

type Run = { text?: string; navigationEndpoint?: { browseEndpoint?: { browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } } } } };
const isArtist = (r: Run) => r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ARTIST';

/**
 * A result's artists, as YouTube Music marks them: the part of its second line ("Lady Gaga &
 * Bruno Mars • MAYHEM • 4:12", parts separated by " • ") that links to an artist's page,
 * wherever it stands (checked live 2026-11-14). null when no part does: the first part is
 * the fallback.
 */
function creditOf(item: Json): string | null {
  const runs = ((((item.flexColumns as Json[]) ?? [])[1]?.musicResponsiveListItemFlexColumnRenderer as Json)?.text as { runs?: Run[] })?.runs ?? [];
  const parts: Run[][] = [[]];
  for (const r of runs) {
    if ((r.text ?? '').trim() === '•') parts.push([]);
    else parts[parts.length - 1].push(r);
  }
  const credit = parts.find((p) => p.some(isArtist));
  return credit ? credit.map((r) => r.text ?? '').join('').trim() || null : null;
}

export function parseSearch(json: unknown): YtmSong[] {
  const songs: YtmSong[] = [];
  for (const item of findAll(json, 'musicResponsiveListItemRenderer') as Json[]) {
    const cols = ((item.flexColumns as Json[]) ?? []).map((c) => runsText((c.musicResponsiveListItemFlexColumnRenderer as Json)?.text));
    const videoId = find(item, 'videoId');
    if (typeof videoId !== 'string' || cols.length < 2) continue;
    const parts = cols[1].split(' • ').map((s) => s.trim());
    const durationS = parseClock(parts[parts.length - 1] ?? '');
    songs.push({ videoId, title: cols[0], artist: creditOf(item) ?? parts[0] ?? '', durationS });
  }
  return songs;
}

export interface YtmLyrics {
  lines: LyricLine[];
  synced: boolean;
  source: string;
}

function sourceLabel(raw: string): string {
  const s = raw.replace(/^Source:\s*/i, '').trim();
  return s ? `${s} via YouTube Music` : 'YouTube Music';
}

/** Lyrics from a browse response: timed (Android client) or plain. */
export function parseLyricsBrowse(json: unknown): YtmLyrics | null {
  const timed = find(json, 'timedLyricsData') as { lyricLine?: string; cueRange?: { startTimeMilliseconds?: string } }[] | undefined;
  if (Array.isArray(timed) && timed.length) {
    const lines = timed.map((t) => ({ startMs: Number(t.cueRange?.startTimeMilliseconds ?? 0), text: (t.lyricLine ?? '').trim() }));
    const synced = lines.some((l) => l.startMs > 0);
    return { lines, synced, source: sourceLabel(String(find(json, 'sourceMessage') ?? '')) };
  }
  const shelf = find(json, 'musicDescriptionShelfRenderer') as Json | undefined;
  const text = shelf ? runsText(shelf.description) : '';
  if (!text.trim()) return null;
  return {
    lines: text.split(/\r?\n/).map((t) => ({ startMs: 0, text: t.trim() })),
    synced: false,
    source: sourceLabel(runsText(shelf!.footer)),
  };
}

export async function lyricsFor(videoId: string, client: Client, fetchImpl: typeof fetch): Promise<YtmLyrics | null> {
  const next = await call('next', { videoId }, client, fetchImpl);
  const tabs = (find(next, 'tabs') as Json[] | undefined) ?? [];
  const lyricsTab = tabs.find((t) => /lyrics/i.test(String((t.tabRenderer as Json)?.title ?? '')));
  const browseId = find(lyricsTab, 'browseId');
  if (typeof browseId !== 'string') return null;
  return parseLyricsBrowse(await call('browse', { browseId }, client, fetchImpl));
}

export interface YtmOptions {
  /**
   * Both searches at once (by ISRC and by name), for a lookup Spotify's lyrics are being held
   * for: when the ISRC isn't known to YouTube Music (about one song in three), the search by
   * name is already under way. One request more when the ISRC is known.
   */
  eager?: boolean;
}

/**
 * The song on YouTube Music: by its ISRC first (the exact recording, however its title and
 * artists are written), then by title and artist, the best candidate rather than the first.
 */
export async function findYtmSong(meta: TrackMeta, fetchImpl: typeof fetch = fetch, opts: YtmOptions = {}): Promise<(YtmSong & { by: 'isrc' | 'name' }) | null> {
  const byName = () =>
    call('search', { query: `${meta.name} ${meta.artists[0] ?? ''}`, params: SONGS_ONLY }, 'web', fetchImpl).then((r) => bestMatch(meta, parseSearch(r)));
  let named: ReturnType<typeof byName> | null = null;
  if (isIsrc(meta.isrc)) {
    if (opts.eager) {
      named = byName();
      named.catch(() => {}); // looked at only when the ISRC doesn't find the song
    }
    const [top] = parseSearch(await call('search', { query: meta.isrc.toUpperCase(), params: SONGS_ONLY }, 'web', fetchImpl));
    if (top && isrcHit(meta, top)) return { ...top, by: 'isrc' };
  }
  const song = await (named ?? byName());
  return song ? { ...song, by: 'name' } : null;
}

export async function ytm(meta: TrackMeta, fetchImpl: typeof fetch = fetch, opts: YtmOptions = {}): Promise<YtmLyrics | null> {
  const song = await findYtmSong(meta, fetchImpl, opts);
  if (!song) return null;
  let failure: unknown;
  const timed = await lyricsFor(song.videoId, 'android', fetchImpl).catch((e) => { failure = e; return null; });
  if (timed?.synced) return timed;
  const plain = await lyricsFor(song.videoId, 'web', fetchImpl).catch((e) => { failure ??= e; return null; });
  const best = plain ?? timed;
  // A request that failed is not "this song has no lyrics": the lookup is incomplete, and is
  // asked again soon instead of being remembered as "none" for days.
  if (!best && failure) throw failure;
  return best;
}
