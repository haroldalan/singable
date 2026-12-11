// Backup translation: the endpoint behind Google's "translate this website" widget
// (translate-pa.googleapis.com/v1/translateHtml), as Traduzir Páginas Web uses it. Used only
// while the main endpoint (google.ts) is paused. Translation only: it has no
// romanization.
//
// The widget's API key is public: Google's widget script carries it for every website that
// embeds the widget. It is read from that script (browser-cached for a year) when first
// needed; should Google move that script, its loader says where it is now. The endpoint answers
// any origin (CORS), so it needs no host permission.
import { RateLimited, googleDeadline } from './googleErrors';
import { loadPause, nextPause, savePause } from './pause';

const ENDPOINT = 'https://translate-pa.googleapis.com/v1/translateHtml';
const WIDGET_SCRIPT =
  'https://translate.googleapis.com/_/translate_http/_/js/k=translate_http.tr.en_US.YusFYy3P_ro.O/am=AAg/d=1/exm=el_conf/ed=1/rs=AN8SPfq1Hb8iJRleQqQc8zhdzXmF9E56eQ/m=el_main';
const MAX_LINES = 100;
const MAX_CHARS = 5000;

let key: string | null = null;
let blockedUntil = 0;
let strikes = 0;
let loaded: Promise<void> | null = null;

/** Reads the pause kept by an earlier life of this worker (once per worker lifetime). */
export function ensureWidgetPauseLoaded(): Promise<void> {
  loaded ??= (async () => {
    const p = await loadPause('widget');
    blockedUntil = Math.max(blockedUntil, p.until);
    strikes = Math.max(strikes, p.strikes);
  })();
  return loaded;
}

/** When the widget endpoint may be asked again (0: now). */
export function widgetBlockedUntil(): number {
  return blockedUntil > Date.now() ? blockedUntil : 0;
}

/** For tests. */
export function resetWidget() {
  key = null;
  blockedUntil = 0;
  strikes = 0;
  loaded = null;
}

function setPause(): void {
  const p = nextPause(strikes);
  strikes = p.strikes;
  blockedUntil = p.until;
  savePause('widget', p);
}

function pause(): never {
  setPause();
  throw new RateLimited('Google Translate (website widget) is rate-limiting this network');
}

/** Google's loader for the widget: it names the widget script's current address. */
const LOADER = 'https://translate.googleapis.com/translate_a/element.js';
const KEY = /['"]x-goog-api-key['"]\s*:\s*['"](\w{39})['"]/i;

/**
 * The widget script's current address, from the loader's text, where it is written escaped
 * ("translate_http\/_\/js\/k\u003dtranslate_http.tr.en_GB.….O\/…\/m\u003del_main", checked
 * 2026-11-14). null when the loader no longer names one.
 */
export function scriptFromLoader(loader: string): string | null {
  const plain = loader.replace(/\\{1,2}u003d|\\x3d/gi, '=').replace(/\\\//g, '/');
  const m = /translate_http\/_\/js\/[^"'\s\\]*?\/m=el_main(?!\w)/.exec(plain);
  return m ? `https://translate.googleapis.com/_/${m[0]}` : null;
}

const quiet = { redirect: 'manual', credentials: 'omit' } as const;

async function keyIn(url: string, fetchImpl: typeof fetch): Promise<string | null> {
  const res = await fetchImpl(url, { ...quiet, ...googleDeadline() });
  return res.ok ? (await res.text()).match(KEY)?.[1] ?? null : null;
}

async function keyFromLoader(fetchImpl: typeof fetch): Promise<string | null> {
  const res = await fetchImpl(LOADER, { ...quiet, ...googleDeadline() });
  const url = res.ok ? scriptFromLoader(await res.text()) : null;
  return url ? keyIn(url, fetchImpl) : null;
}

/**
 * The widget's key: from the script at the address kept here, or, when Google has moved the
 * script on, from the one its loader names now. `fresh`: the key just read was refused, so
 * the loader's script is asked first.
 */
async function widgetKey(fetchImpl: typeof fetch, fresh = false): Promise<string> {
  if (key) return key;
  const kept = () => keyIn(WIDGET_SCRIPT, fetchImpl);
  const current = () => keyFromLoader(fetchImpl);
  for (const way of fresh ? [current, kept] : [kept, current]) {
    const found = await way().catch(() => null);
    if (found) return (key = found);
  }
  throw new Error("Google's widget script has no key");
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function unescapeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function batches(lines: string[]): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  let len = 0;
  for (const l of lines) {
    if (cur.length && (cur.length >= MAX_LINES || len + l.length > MAX_CHARS)) { out.push(cur); cur = []; len = 0; }
    cur.push(l);
    len += l.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

async function send(batch: string[], target: string, fetchImpl: typeof fetch, source = 'auto', retried = false): Promise<string[]> {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'content-type': 'application/json+protobuf', 'x-goog-api-key': await widgetKey(fetchImpl, retried) },
    body: JSON.stringify([[batch.map(escapeHtml), source, target], 'te']),
    redirect: 'manual',
    ...googleDeadline(),
  });
  if (res.status === 429 || res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) pause();
  // A key Google has replaced: read the script again, once.
  if ((res.status === 400 || res.status === 403) && !retried) {
    key = null;
    return send(batch, target, fetchImpl, source, true);
  }
  if (!res.ok) throw new Error(`Google Translate (website widget) HTTP ${res.status}`);
  const j = (await res.json()) as [string[]?, string[]?];
  const out = j?.[0];
  if (!Array.isArray(out) || out.length !== batch.length) throw new Error('Google Translate (website widget): unexpected answer');
  return out.map((t) => unescapeHtml(String(t ?? '')).trim());
}

/**
 * Translates lines, one result per line ('' for an empty line). Any failure (rate limit, no
 * key, an answer we can't read) pauses the backup like a rate limit: it is never asked song
 * after song while it doesn't work.
 */
/** `source`: the lines' language, or 'auto' (Google detects one language for the whole request). */
export async function widgetTranslate(lines: string[], target: string, fetchImpl: typeof fetch = fetch, source = 'auto'): Promise<string[]> {
  await ensureWidgetPauseLoaded();
  if (Date.now() < blockedUntil) throw new RateLimited('Google Translate (website widget) is rate-limiting this network');
  try {
    return await translateAll(lines, target, fetchImpl, source);
  } catch (e) {
    if (!(e instanceof RateLimited)) setPause();
    throw e;
  }
}

async function translateAll(lines: string[], target: string, fetchImpl: typeof fetch, source: string): Promise<string[]> {
  const idx = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
  const out = lines.map(() => '');
  let at = 0;
  for (const batch of batches(idx.map((i) => lines[i].trim()))) {
    const tr = await send(batch, target, fetchImpl, source);
    tr.forEach((t, k) => (out[idx[at + k]] = t));
    at += batch.length;
  }
  if (strikes) {
    strikes = 0;
    savePause('widget', { until: 0, strikes: 0 });
  }
  return out;
}
