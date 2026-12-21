// GET /v1/lyrics?title=&artist=&duration=: NetEase Cloud Music's synced lyrics for a song, the
// extension's last place to look, asked only when its own sources (YouTube Music, Unison,
// LRCLIB) have no synced copy. Mostly new anime and J-pop songs Spotify has no lyrics for
// (docs/lyrics-benchmark.md: 17 of the 21 nobody else had).
//
// The server only passes the question on: NetEase answers no request from a browser extension
// (no CORS headers), and the extension reaching it itself would need a new permission, which
// Chrome asks every user to approve before the extension works again. It searches, keeps the
// songs whose length is within 3 s and that aren't instrumental versions, the singer's own
// first, and fetches the lyrics of up to three. Which one is the song is the extension's
// matcher's call (src/background/lyrics/netease.ts), the same one every other source goes
// through.
//
// Nothing is kept in the database (schema.sql: lyrics are never stored there). An answer is
// kept in the data centre's cache for a while, so a song many listeners play is asked of
// NetEase once per data centre, not once per listener.

/** One NetEase song near the length asked for, with its lyrics as NetEase gives them (LRC). */
export interface Candidate {
  title: string;
  artist: string;
  durationS: number;
  lrc: string;
}

export interface LyricsAsk {
  title: string;
  artist: string;
  durationS: number;
}

const MAX_TEXT = 300;
/** No song is longer than this (seconds). */
const MAX_DURATION_S = 2 * 3600;
/** Lengths further apart than this are other recordings (the extension's matcher uses the same). */
export const TOLERANCE_S = 3;
/** Songs whose lyrics are fetched, at most. */
export const MAX_CANDIDATES = 3;
/** Results of the search looked at. */
const SEARCH_LIMIT = 10;
/** A song's lyrics larger than this are no song's (bytes, roughly). */
const MAX_LRC = 100_000;
const TIMEOUT_MS = 8000;
/**
 * A request that fails this soon was turned away, not lost: it is asked once more, after a
 * pause. A slow failure isn't, since the extension stops waiting after 12 s.
 */
export const QUICK_MS = 2000;
export const PAUSE_MS = 400;
const RETRY_TIMEOUT_MS = 4000;

/** The question, or null when it isn't one: a title, an artist (may be empty), a length in whole seconds. */
export function parseAsk(url: URL): LyricsAsk | null {
  const title = (url.searchParams.get('title') ?? '').trim();
  const artist = (url.searchParams.get('artist') ?? '').trim();
  const d = url.searchParams.get('duration') ?? '';
  if (!title || title.length > MAX_TEXT || artist.length > MAX_TEXT || !/^\d{1,5}$/.test(d)) return null;
  const durationS = Number(d);
  if (durationS < 1 || durationS > MAX_DURATION_S) return null;
  return { title, artist, durationS };
}

/**
 * What is searched for: the title without what Spotify adds about the release ("(feat. X)",
 * "- From 'Film'", "- Remastered 2011"), then the first artist. NetEase's search finds the
 * song by its name and singer; those notes only push it down.
 */
export function searchQuery(title: string, artist: string): string {
  const bare = title
    .replace(/\s+[-–—]\s+(from|feat\.?|ft\.?|remaster(ed)?|live|radio edit|single version)\b.*$/i, '')
    .replace(/\s*[([（【][^)\]）】]*\b(feat|ft\.|from|remaster|version|edit|prod\.)[^)\]）】]*[)\]）】]/gi, '')
    .trim();
  return `${bare || title} ${artist}`.trim();
}

/** Versions without the singing ("Instrumental", "Off Vocal", 伴奏, カラオケ...). */
export const isInstrumental = (title: string) =>
  /\b(instrumental|inst\.?|karaoke|off[\s-]?vocal|backing\s+track|minus\s+one)(?![\p{L}])/iu.test(title) || /伴奏|纯音乐|純音樂|カラオケ|オフボーカル/u.test(title);

const loose = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

interface Song {
  id: number;
  name: string;
  ar?: { name?: string }[];
  dt?: number;
}

interface LyricAnswer {
  code?: number;
  nolyric?: boolean;
  uncollected?: boolean;
  pureMusic?: boolean;
  lrc?: { lyric?: string };
}

/**
 * A NetEase request failed (unreachable, refused, not JSON): the answer is "try later", not
 * "none". `why` is what the counts keep (stats.ts): the step and the cause, never the song.
 */
export class UpstreamFailed extends Error {
  constructor(readonly why: string) {
    super(`NetEase: ${why}`);
  }
}

/** Told of every request that failed, also when asking again then worked. */
export type OnFailure = (why: string) => void;

const BASE = 'https://music.163.com/api';
const HEADERS = { 'user-agent': 'Mozilla/5.0', referer: 'https://music.163.com/' };

async function getOnce<T extends { code?: number }>(step: 'search' | 'lyrics', url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<T> {
  const timedOut = (e: unknown) => (e as Error)?.name === 'TimeoutError';
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new UpstreamFailed(`${step} ${timedOut(e) ? 'timeout' : 'unreachable'}`);
  }
  if (!res.ok) throw new UpstreamFailed(`${step} http ${res.status}`);
  let body: T;
  try {
    body = (await res.json()) as T;
  } catch (e) {
    throw new UpstreamFailed(`${step} ${timedOut(e) ? 'timeout' : 'not json'}`);
  }
  if (!body || typeof body !== 'object') throw new UpstreamFailed(`${step} not json`);
  // NetEase also refuses with HTTP 200 and a code of its own in the answer.
  if (typeof body.code === 'number' && body.code !== 200) throw new UpstreamFailed(`${step} code ${body.code}`);
  return body;
}

/** One NetEase request, asked once more when it fails quickly. */
async function getJson<T extends { code?: number }>(step: 'search' | 'lyrics', url: string, fetchImpl: typeof fetch, onFailure: OnFailure): Promise<T> {
  const attempt = (timeoutMs: number) =>
    getOnce<T>(step, url, fetchImpl, timeoutMs).catch((e: unknown) => {
      if (e instanceof UpstreamFailed) onFailure(e.why);
      throw e;
    });
  const started = Date.now();
  try {
    return await attempt(TIMEOUT_MS);
  } catch (e) {
    if (Date.now() - started > QUICK_MS) throw e;
  }
  await new Promise((r) => setTimeout(r, PAUSE_MS));
  return attempt(RETRY_TIMEOUT_MS);
}

/** Whether LRC text has timed lines with words (not only "[00:00] 纯音乐，请欣赏" or nothing). */
const hasTimedWords = (lrc: string) => (lrc.match(/^\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\][^\S\n]*\S/gm) ?? []).length >= 4;

/**
 * NetEase's songs for the question, near its length, with their lyrics: none is an answer
 * (NetEase doesn't have it); a failed request throws UpstreamFailed.
 */
export async function neteaseCandidates(ask: LyricsAsk, fetchImpl: typeof fetch = fetch, onFailure: OnFailure = () => {}): Promise<Candidate[]> {
  const q = new URLSearchParams({ s: searchQuery(ask.title, ask.artist), type: '1', limit: String(SEARCH_LIMIT) });
  const found = await getJson<{ code?: number; result?: { songs?: Song[] } }>('search', `${BASE}/cloudsearch/pc?${q}`, fetchImpl, onFailure);
  const singer = loose(ask.artist);
  const askedInstrumental = isInstrumental(ask.title);
  const near = (found.result?.songs ?? [])
    .filter((s) => typeof s.id === 'number' && typeof s.dt === 'number' && Math.abs(s.dt / 1000 - ask.durationS) <= TOLERANCE_S)
    .filter((s) => isInstrumental(s.name ?? '') === askedInstrumental)
    .map((s, i) => ({ s, i, own: !!singer && (s.ar ?? []).some((a) => loose(a.name ?? '') === singer) }))
    // The singer's own release first (a cover of the same length comes up under the same title), then NetEase's order.
    .sort((a, b) => Number(b.own) - Number(a.own) || a.i - b.i)
    .slice(0, MAX_CANDIDATES)
    .map((x) => x.s);
  let lost: unknown;
  const lyrics = await Promise.all(
    near.map((s) =>
      getJson<LyricAnswer>('lyrics', `${BASE}/song/lyric?id=${s.id}&lv=1`, fetchImpl, onFailure).catch((e: unknown) => {
        lost = e;
        return null;
      }),
    ),
  );
  const out: Candidate[] = [];
  near.forEach((s, i) => {
    const l = lyrics[i];
    const lrc = l?.lrc?.lyric ?? '';
    if (!l || l.nolyric || l.uncollected || l.pureMusic || lrc.length > MAX_LRC || !hasTimedWords(lrc)) return;
    out.push({ title: s.name, artist: (s.ar ?? []).map((a) => a.name ?? '').filter(Boolean).join(' / '), durationS: Math.round((s.dt ?? 0) / 1000), lrc });
  });
  // A lyrics request failed and none of the others has the song: NetEase is down, or the one that
  // failed was the song, not "NetEase has none" (that answer is kept a day).
  if (!out.length && lost) throw lost;
  return out;
}

/** The data centre's cache of answers. */
export interface LyricsEdge {
  get(key: string): Promise<Candidate[] | null>;
  put(key: string, candidates: Candidate[]): Promise<void>;
}

/** An answer with lyrics is kept a week; "NetEase has none" a day (it may add the song). */
export const FOUND_TTL_S = 7 * 24 * 3600;
export const NONE_TTL_S = 24 * 3600;

export function cloudflareLyricsEdge(): LyricsEdge | undefined {
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) return undefined;
  const at = (key: string) => `https://edge.spotify-karaoke.invalid/v1/lyrics/${key}`;
  return {
    async get(key) {
      const hit = await cache.match(at(key));
      return hit ? ((await hit.json()) as Candidate[]) : null;
    },
    async put(key, candidates) {
      await cache.put(at(key), new Response(JSON.stringify(candidates), {
        headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${candidates.length ? FOUND_TTL_S : NONE_TTL_S}` },
      }));
    },
  };
}

/** The cache key: the question, hashed. */
export async function askKey(ask: LyricsAsk): Promise<string> {
  const bytes = new TextEncoder().encode(`netease 1\n${ask.title}\n${ask.artist}\n${ask.durationS}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
