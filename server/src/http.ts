// The Worker's front door.
//
// GET /v1/translation/<target>/<fingerprint>: is this song translated? Asked when a song's
// lyrics load, by a one-way hash of its lines. Read only: it never sees the lines, never
// starts a translation, never counts against a listener, and writes nothing about the song
// or the listener. (Every request, of any kind, adds one data point to the server's counts:
// how it was answered and in which languages, nothing about who asked. stats.ts)
//
// GET /v1/lyrics?title=&artist=&duration=: NetEase's synced lyrics for a song, passed on
// (lyrics.ts). Asked only for a song the extension's own sources have no synced copy of.
//
// POST /v1/translate: the song's lines, asked when its lyrics are on screen. A song already
// translated is answered from the data centre's cache or the database, with nothing written;
// only a song without a translation goes on to the backlog's Durable Object (translator.ts).
import type { Submitted } from './backlog';
import { LIMITS, cacheKey, keyOf, parseRequest, utcDay, visitorAddress, visitorId, type Request as Song } from './core';
import { readTranslation } from './d1';
import { configFrom, type Env } from './env';
import { serves } from './languages';
import { UpstreamFailed, askKey, cloudflareLyricsEdge, neteaseCandidates, parseAsk, type Candidate, type LyricsAsk, type LyricsEdge, type OnFailure } from './lyrics';
import { analytics, type Outcome, type Point, type Recorder } from './stats';

/**
 * No website may use the server: a request from a web page's origin is refused before any
 * work, so no page can spend the budget through its visitors' browsers. Any browser extension
 * may (chrome-extension:// in Chrome and Edge, moz-extension:// in Firefox: this one's id is
 * not checked, and Firefox gives every install its own), and so may tools outside a browser,
 * which send no Origin. The daily limits per address are what bound both.
 */
export function originAllowed(origin: string | null): boolean {
  return origin === null || /^(chrome-extension|moz-extension):\/\/[a-z0-9-]+$/i.test(origin);
}

function cors(origin: string | null): Record<string, string> {
  return origin
    ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-expose-headers': 'x-source, retry-after', 'access-control-max-age': '86400', vary: 'Origin' }
    : {};
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** A cache in front of the database, close to the listener. */
export interface Edge {
  get(key: string): Promise<(string | null)[] | null>;
  put(key: string, translations: (string | null)[]): Promise<void>;
  /** A lookup found no translation for this key a moment ago. */
  missing(key: string): Promise<boolean>;
  noteMissing(key: string): Promise<void>;
  forgetMissing(key: string): Promise<void>;
}

/** How long a data centre keeps a song's translation before asking the database again. */
const EDGE_TTL_S = 24 * 3600;
/**
 * How long a data centre remembers that a song has no translation, so a popular song nobody
 * has opened the lyrics of yet doesn't reach the database on every play. Short: once someone
 * does open them, other listeners here get the translation within minutes.
 */
export const MISSING_TTL_S = 5 * 60;

/** Cloudflare's cache in the data centre answering the request (not shared between data centres). */
function cloudflareEdge(): Edge | undefined {
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) return undefined;
  const at = (key: string) => `https://edge.spotify-karaoke.invalid/v1/translation/${key}`;
  const none = (key: string) => `https://edge.spotify-karaoke.invalid/v1/missing/${key}`;
  return {
    missing: async (key) => !!(await cache.match(none(key))),
    async noteMissing(key) {
      await cache.put(none(key), new Response('', { headers: { 'cache-control': `public, max-age=${MISSING_TTL_S}` } }));
    },
    async forgetMissing(key) {
      await cache.delete(none(key));
    },
    async get(key) {
      const hit = await cache.match(at(key));
      return hit ? ((await hit.json()) as (string | null)[]) : null;
    },
    async put(key, translations) {
      await cache.put(at(key), new Response(JSON.stringify(translations), {
        headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${EDGE_TTL_S}` },
      }));
    },
  };
}

/** What a listener refused by the rate limiter is told to wait (seconds): the limiter counts by the minute. */
const RATE_RETRY_S = 60;

/**
 * Whether this listener may ask now: Cloudflare's rate limiter, where it is bound (wrangler.jsonc
 * `ratelimits`; not in tests). A limiter that fails lets the request through.
 */
async function withinRate(env: Env, who: string): Promise<boolean> {
  if (!env.RATE_LIMITER?.limit) return true;
  return env.RATE_LIMITER.limit({ key: who }).then((r) => r.success, (e) => {
    // Let through, but never silently: a limiter that isn't limiting has to show in the log.
    console.error(`rate limiter failed: ${String((e as Error)?.message || e)}`);
    return true;
  });
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).byteLength;

/** The backlog's single Durable Object. */
const backlogOf = (env: Env) => env.TRANSLATOR.get(env.TRANSLATOR.idFromName('backlog'), { locationHint: 'apac' });

export interface Overrides {
  /** Where each request's data point goes (stats.ts); tests pass their own. */
  record?: Recorder;
  edge?: Edge | null;
  read?: (key: string) => Promise<(string | null)[] | null>;
  submit?: (req: Song & { key: string; who: string }) => Promise<Submitted>;
  status?: () => Promise<unknown>;
  now?: number;
  /** The data centre's cache of NetEase answers; null: none. */
  lyricsEdge?: LyricsEdge | null;
  /** Asks NetEase (lyrics.ts neteaseCandidates); tests pass their own. */
  netease?: (ask: LyricsAsk, onFailure: OnFailure) => Promise<Candidate[]>;
}

/** Runs work after the answer is sent, when the platform allows it. */
type Later = (p: Promise<unknown>) => void;

/** What a request turned out to be, filled in as it is answered, for its data point. */
type Note = Omit<Point, 'kind' | 'ms' | 'what'> & { what?: Outcome };

/** GET /v1/translation/<target>/<fingerprint>: the fingerprint is a SHA-256, in hex. */
const LOOKUP = /^\/v1\/translation\/([A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*)\/([0-9a-f]{64})$/;

/**
 * Whether a song is translated, by its fingerprint: its translation, or null. Read only, and
 * about nobody: no address is looked at, nothing is counted, nothing is queued. A song
 * without one is translated when a listener opens its lyrics (POST /v1/translate).
 */
async function lookup(
  target: string,
  fp: string,
  targets: string[],
  edge: Edge | undefined,
  read: (key: string) => Promise<(string | null)[] | null>,
  headers: Record<string, string>,
  later: Later,
  note: Note,
): Promise<Response> {
  note.route = 'lookup';
  note.target = target;
  if (!serves(targets, target)) {
    note.what = 'not-served';
    return json(422, { error: 'target language not served' }, headers);
  }
  const key = await keyOf(target, fp);
  const answer = (translations: (string | null)[] | null, source: 'edge' | 'db') => {
    note.what = translations ? source : source === 'edge' ? 'edge-none' : 'none';
    return json(200, { translations }, { ...headers, 'x-source': source, 'cache-control': `public, max-age=${translations ? EDGE_TTL_S : MISSING_TTL_S}` });
  };
  const near = await edge?.get(key).catch(() => null);
  if (near) return answer(near, 'edge');
  if (await edge?.missing(key).catch(() => false)) return answer(null, 'edge');
  const stored = await read(key);
  if (stored) {
    if (edge) later(edge.put(key, stored));
    return answer(stored, 'db');
  }
  if (edge) later(edge.noteMissing(key));
  return answer(null, 'db');
}

/** How long the extension may keep an answer itself: as long as the data centre does. */
const lyricsCacheControl = (found: boolean) => `public, max-age=${found ? 7 * 24 * 3600 : 24 * 3600}`;

/**
 * GET /v1/lyrics: NetEase's songs near the length asked for, with their lyrics, from the data
 * centre's cache or NetEase. Counted against the listener's requests a minute, like a
 * translation. NetEase failing is a 502: the extension asks again later, nothing is cached.
 */
async function lyrics(request: Request, url: URL, env: Env, o: Overrides, headers: Record<string, string>, later: Later, note: Note): Promise<Response> {
  note.route = 'lyrics';
  if (request.method !== 'GET') {
    note.what = 'bad-method';
    return json(405, { error: 'GET only' }, headers);
  }
  const ask = parseAsk(url);
  if (!ask) {
    note.what = 'refused';
    return json(400, { error: 'title, artist and duration (seconds) wanted' }, headers);
  }
  const edge = o.lyricsEdge === null ? undefined : o.lyricsEdge ?? cloudflareLyricsEdge();
  const key = await askKey(ask);
  const answer = (candidates: Candidate[], source: 'edge' | 'netease') => {
    note.what = source === 'edge' ? (candidates.length ? 'edge' : 'edge-none') : candidates.length ? 'found' : 'none';
    return json(200, { candidates }, { ...headers, 'x-source': source, 'cache-control': lyricsCacheControl(candidates.length > 0) });
  };
  const near = await edge?.get(key).catch(() => null);
  if (near) return answer(near, 'edge');
  // Only a question that reaches NetEase counts against the listener: a cached answer costs nothing.
  const now = o.now ?? Date.now();
  const who = await visitorId(env.IP_SALT, utcDay(now), visitorAddress(request.headers.get('cf-connecting-ip') ?? 'unknown'));
  if (!(await withinRate(env, who))) {
    note.what = 'rate-limited';
    return json(429, { error: 'too many requests' }, { ...headers, 'retry-after': String(RATE_RETRY_S) });
  }
  let candidates: Candidate[];
  try {
    candidates = await (o.netease ?? ((a, failed) => neteaseCandidates(a, fetch, failed)))(ask, (why) => { note.why = why; });
  } catch (e) {
    note.what = 'upstream-failed';
    if (!(e instanceof UpstreamFailed)) console.error(`lyrics: ${String((e as Error)?.message || e)}`);
    return json(502, { error: 'NetEase could not be reached' }, { ...headers, 'retry-after': '1800' });
  }
  if (edge) later(edge.put(key, candidates));
  return answer(candidates, 'netease');
}

/** Answers a request, then adds its data point: how it was answered, in which languages, how fast. */
export async function handle(request: Request, env: Env, o: Overrides = {}, later: Later = (p) => void p.catch(() => {})): Promise<Response> {
  const started = Date.now();
  const note: Note = { route: 'other' };
  const res = await respond(request, env, o, later, note);
  try {
    (o.record ?? analytics(env.STATS))({ kind: 'request', ...note, what: note.what ?? 'not-found', ms: Date.now() - started });
  } catch {
    // A count that can't be made never fails a request.
  }
  return res;
}

async function respond(request: Request, env: Env, o: Overrides, later: Later, note: Note): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (!originAllowed(origin)) {
    note.what = 'forbidden';
    return json(403, { error: 'only the Singable extension may use this server' });
  }
  const headers = cors(origin);

  if (request.method === 'OPTIONS') {
    note.what = 'preflight';
    return new Response(null, { status: 204, headers });
  }
  if (url.pathname === '/' && request.method === 'GET') {
    note.what = 'status';
    return new Response('Singable translation server. https://github.com/haroldalan/singable\n', { headers: { 'content-type': 'text/plain', ...headers } });
  }
  // How long the backlog is (no lyrics): for `npm run stats` and anyone curious.
  if (url.pathname === '/v1/backlog' && request.method === 'GET') {
    note.what = 'status';
    return json(200, await (o.status ?? (() => backlogOf(env).status()))(), headers);
  }
  const edge = o.edge === null ? undefined : o.edge ?? cloudflareEdge();
  const read = o.read ?? ((k: string) => readTranslation(env.DB, k));
  if (url.pathname === '/v1/lyrics') return lyrics(request, url, env, o, headers, later, note);
  const asked = LOOKUP.exec(url.pathname);
  if (asked && request.method === 'GET') return lookup(asked[1]!, asked[2]!, configFrom(env).targets, edge, read, headers, later, note);
  if (url.pathname !== '/v1/translate') return json(404, { error: 'not found' }, headers);
  note.route = 'translate';
  if (request.method !== 'POST') {
    note.what = 'bad-method';
    return json(405, { error: 'POST only' }, headers);
  }

  // The listener, for the limits: a salted daily hash of the address, never the address itself.
  const now = o.now ?? Date.now();
  const who = await visitorId(env.IP_SALT, utcDay(now), visitorAddress(request.headers.get('cf-connecting-ip') ?? 'unknown'));
  if (!(await withinRate(env, who))) {
    note.what = 'rate-limited';
    return json(429, { error: 'too many requests' }, { ...headers, 'retry-after': String(RATE_RETRY_S) });
  }

  // Too large by its own account: refused unread. Then by what was actually sent, in bytes.
  const tooLarge = () => {
    note.what = 'too-large';
    return json(413, { error: 'request too large' }, headers);
  };
  if (Number(request.headers.get('content-length')) > LIMITS.maxBodyBytes) return tooLarge();
  const text = await request.text();
  if (utf8Bytes(text) > LIMITS.maxBodyBytes) return tooLarge();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    note.what = 'refused';
    return json(400, { error: 'not JSON' }, headers);
  }
  const req = parseRequest(body, configFrom(env));
  if ('error' in req) {
    note.what = req.status === 422 ? 'not-served' : req.status === 413 ? 'too-large' : 'refused';
    return json(req.status, { error: req.error }, headers);
  }
  note.language = req.language;
  note.target = req.target;
  note.lines = req.lines.length;

  const key = await cacheKey(req.target, req.lines);
  const answer = (translations: (string | null)[], source: 'edge' | 'db' | 'ai') => {
    note.what = source;
    return json(200, { translations, cached: source !== 'ai' }, { ...headers, 'x-source': source });
  };
  const usable = (t: (string | null)[] | null): t is (string | null)[] => !!t && t.length === req.lines.length;

  // Translated already: from this data centre's cache, else the database. Nothing is written.
  const near = await edge?.get(key).catch(() => null);
  if (usable(near ?? null)) return answer(near!, 'edge');
  const stored = await read(key);
  if (usable(stored)) {
    if (edge) later(Promise.all([edge.put(key, stored), edge.forgetMissing(key)]));
    return answer(stored, 'db');
  }

  // Not yet: the backlog translates it now if it can, or keeps it in turn.
  const out = await (o.submit ?? ((r) => backlogOf(env).submit(r)))({ ...req, key, who });
  if (out.status === 200) {
    // Translated now: lookups here find it at once, not after the "none" a lookup left expires.
    if (edge) later(Promise.all([edge.put(key, out.translations), edge.forgetMissing(key)]));
    return answer(out.translations, 'ai');
  }
  if (out.status === 202) {
    note.what = 'queued';
    return json(202, { queued: true, position: out.position }, headers);
  }
  // The AI couldn't translate this song: the extension keeps Google's and doesn't ask again for a day.
  if (out.status === 409) {
    note.what = 'gave-up';
    return json(409, { error: out.error }, headers);
  }
  note.what = 'daily-limit';
  return json(429, { error: out.error }, { ...headers, 'retry-after': String(out.retryAfter) });
}
