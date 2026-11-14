// The Worker's front door: POST /v1/translate. A song already translated is answered from the
// data centre's cache or the database, with nothing written; only a song without a translation
// goes on to the backlog's Durable Object (translator.ts).
import type { Submitted } from './backlog';
import { LIMITS, cacheKey, parseRequest, utcDay, visitorAddress, visitorId, type Request as Song } from './core';
import { readTranslation } from './d1';
import { configFrom, type Env } from './env';

/**
 * Only the extension may use the server from a browser: its pages are chrome-extension://
 * (Chrome, Edge) or moz-extension:// (Firefox). A website's request is refused before any work,
 * so no page can spend the budget through its visitors' browsers. (Tools outside a browser
 * send no Origin; the daily limits are what bound them.)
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
}

/** How long a data centre keeps a song's translation before asking the database again. */
const EDGE_TTL_S = 24 * 3600;

/** Cloudflare's cache in the data centre answering the request (not shared between data centres). */
function cloudflareEdge(): Edge | undefined {
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) return undefined;
  const at = (key: string) => `https://edge.spotify-karaoke.invalid/v1/translation/${key}`;
  return {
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
  edge?: Edge | null;
  read?: (key: string) => Promise<(string | null)[] | null>;
  submit?: (req: Song & { key: string; who: string }) => Promise<Submitted>;
  status?: () => Promise<unknown>;
  now?: number;
}

/** Runs work after the answer is sent, when the platform allows it. */
type Later = (p: Promise<unknown>) => void;

export async function handle(request: Request, env: Env, o: Overrides = {}, later: Later = (p) => void p.catch(() => {})): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (!originAllowed(origin)) return json(403, { error: 'only the Spotify Karaoke extension may use this server' });
  const headers = cors(origin);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (url.pathname === '/' && request.method === 'GET') {
    return new Response('Spotify Karaoke translation server. https://github.com/haroldalan/spotify-karaoke\n', { headers: { 'content-type': 'text/plain', ...headers } });
  }
  // How long the backlog is (no lyrics): for `npm run stats` and anyone curious.
  if (url.pathname === '/v1/backlog' && request.method === 'GET') {
    return json(200, await (o.status ?? (() => backlogOf(env).status()))(), headers);
  }
  if (url.pathname !== '/v1/translate') return json(404, { error: 'not found' }, headers);
  if (request.method !== 'POST') return json(405, { error: 'POST only' }, headers);

  // The listener, for the limits: a salted daily hash of the address, never the address itself.
  const now = o.now ?? Date.now();
  const who = await visitorId(env.IP_SALT, utcDay(now), visitorAddress(request.headers.get('cf-connecting-ip') ?? 'unknown'));
  if (!(await withinRate(env, who))) return json(429, { error: 'too many requests' }, { ...headers, 'retry-after': String(RATE_RETRY_S) });

  // Too large by its own account: refused unread. Then by what was actually sent, in bytes.
  const tooLarge = () => json(413, { error: 'request too large' }, headers);
  if (Number(request.headers.get('content-length')) > LIMITS.maxBodyBytes) return tooLarge();
  const text = await request.text();
  if (utf8Bytes(text) > LIMITS.maxBodyBytes) return tooLarge();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'not JSON' }, headers);
  }
  const req = parseRequest(body, configFrom(env));
  if ('error' in req) return json(req.status, { error: req.error }, headers);

  const key = await cacheKey(req.target, req.lines);
  const answer = (translations: (string | null)[], source: 'edge' | 'db' | 'ai') =>
    json(200, { translations, cached: source !== 'ai' }, { ...headers, 'x-source': source });
  const usable = (t: (string | null)[] | null): t is (string | null)[] => !!t && t.length === req.lines.length;

  // Translated already: from this data centre's cache, else the database. Nothing is written.
  const edge = o.edge === null ? undefined : o.edge ?? cloudflareEdge();
  const near = await edge?.get(key).catch(() => null);
  if (usable(near ?? null)) return answer(near!, 'edge');
  const stored = await (o.read ?? ((k: string) => readTranslation(env.DB, k)))(key);
  if (usable(stored)) {
    if (edge) later(edge.put(key, stored));
    return answer(stored, 'db');
  }

  // Not yet: the backlog translates it now if it can, or keeps it in turn.
  const out = await (o.submit ?? ((r) => backlogOf(env).submit(r)))({ ...req, key, who });
  if (out.status === 200) {
    if (edge) later(edge.put(key, out.translations));
    return answer(out.translations, 'ai');
  }
  if (out.status === 202) return json(202, { queued: true, position: out.position }, headers);
  return json(429, { error: out.error }, { ...headers, 'retry-after': String(out.retryAfter) });
}
