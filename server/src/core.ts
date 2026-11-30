// The translation service's shared pieces, apart from Cloudflare: what a request may hold, a
// song's cache key, the daily clock, and one AI translation with its retries. The backlog
// (backlog.ts) decides when songs are translated; index.ts serves translations already made.

import { inTargetLanguage, serves } from './languages';

/** Bump when the prompt changes what translations look like: songs are translated again. */
export const PROMPT_VERSION = 2;

export const LIMITS = {
  maxLines: 250,
  maxLineChars: 300,
  maxChars: 15_000,
  maxBodyBytes: 64 * 1024,
};

export interface Config {
  /** Target languages served, e.g. ['en', 'es'], or ['*'] for every language the extension offers (languages.ts). */
  targets: string[];
  /** Output tokens the AI may produce per UTC day, across everyone. */
  dailyOutputTokens: number;
  /** New songs one listener may add to the backlog per UTC day. */
  dailySongsPerVisitor: number;
  /** Characters of new songs (askedChars) one listener may add per UTC day; 0: no limit. */
  dailyCharsPerVisitor: number;
  /** Songs translated at the same time. */
  concurrency: number;
}

export interface AiAnswer {
  /** One translation per line asked, in order. */
  translations: string[];
  input: number;
  output: number;
  /** Which model answered ('@cf/google/gemma-4-26b-a4b-it', 'gemini-3.1-flash-lite'), recorded with the translation. */
  model: string;
}

/**
 * Why an AI is left alone for a while (providers.ts): its free daily allowance is spent, its
 * per-minute limit was reached, or its key was refused (revoked, say).
 */
export type RestWhy = 'quota' | 'minute' | 'key-refused';

/**
 * Thrown by an AI client: `busy` means try again soon (rate-limited or overloaded); `rest`, that
 * this AI shouldn't be asked again before `until` (ms). `retryAt` (providers.ts, when every AI
 * is resting): nothing can be translated before then, so there is no point trying sooner.
 */
export class UpstreamError extends Error {
  constructor(message: string, readonly busy = false, readonly rest?: { why: RestWhy; until: number }, readonly retryAt?: number) {
    super(message);
  }
}

/**
 * One request to the AI. `attempt` counts the tries for this song (0 first): providers.ts asks
 * a different AI first on a second try, after an unusable answer.
 */
export type Translate = (req: { language: string | null; target: string; lines: string[]; attempt?: number }) => Promise<AiAnswer>;

export interface Request {
  target: string;
  language: string | null;
  lines: string[];
}

/** The same as the extension's normalizeLine: lines compare equal however they were spaced. */
export const normalizeLine = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

const hasLetters = (s: string) => /\p{L}/u.test(s);

/** A request's fields, checked. A string: what is wrong with it. */
export function parseRequest(body: unknown, config: Pick<Config, 'targets'>): Request | { error: string; status: 400 | 413 | 422 } {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || b.v !== 1) return { error: 'expected {v: 1, target, lines}', status: 400 };
  if (typeof b.target !== 'string' || !serves(config.targets, b.target)) return { error: 'target language not served', status: 422 };
  const language = b.language == null ? null : b.language;
  if (language !== null && (typeof language !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(language))) {
    return { error: 'language must be a language tag', status: 400 };
  }
  if (!Array.isArray(b.lines) || !b.lines.length || !b.lines.every((l) => typeof l === 'string')) {
    return { error: 'lines must be a list of strings', status: 400 };
  }
  const lines = (b.lines as string[]).map(normalizeLine);
  if (lines.length > LIMITS.maxLines || lines.some((l) => l.length > LIMITS.maxLineChars) || lines.join('').length > LIMITS.maxChars) {
    return { error: 'too many lines or characters for a song', status: 413 };
  }
  if (!lines.some(hasLetters)) return { error: 'no words to translate', status: 400 };
  return { target: b.target, language: language as string | null, lines };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * A song's place in the cache and the backlog: its lines and the target language, not the
 * model, so a new model keeps the songs translated so far.
 */
export const cacheKey = async (target: string, lines: string[]) => keyOf(target, await fingerprint(lines));

/**
 * A song's fingerprint: a one-way hash of its lines (normalized, joined by line breaks). The
 * extension computes the same one (its src/shared/fingerprint.ts) to ask whether a song is
 * translated without sending its lines.
 */
export const fingerprint = (lines: string[]) => sha256(lines.join('\n'));

/** A translation's key, from the song's fingerprint: what the lookup by fingerprint reads. */
export const keyOf = (target: string, fp: string) => sha256(`${PROMPT_VERSION}\n${target}\n${fp}`);

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function ipv4Bytes(text: string): number[] | null {
  const bytes = IPV4.exec(text)?.slice(1).map(Number) ?? [];
  return bytes.length === 4 && bytes.every((b) => b <= 255) ? bytes : null;
}

/** An IPv6 address's eight groups, `::` filled in and an IPv4 ending read; null when it isn't one. */
function ipv6Groups(ip: string): number[] | null {
  if (!ip.includes(':')) return null;
  let text = ip;
  const end = ip.slice(ip.lastIndexOf(':') + 1);
  if (end.includes('.')) {
    const b = ipv4Bytes(end);
    if (!b) return null;
    text = `${ip.slice(0, ip.lastIndexOf(':') + 1)}${((b[0]! << 8) | b[1]!).toString(16)}:${((b[2]! << 8) | b[3]!).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const groups = (part: string) => (part ? part.split(':') : []);
  const head = groups(halves[0]!);
  const tail = groups(halves[1] ?? '');
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(missing).fill('0'), ...tail];
  return all.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? all.map((g) => parseInt(g, 16)) : null;
}

/**
 * The address a listener is counted by. One IPv6 connection has a whole /64 to take addresses
 * from, so an IPv6 address counts as its first four groups (written one way, so the same /64
 * always reads the same); IPv4, alone or carried inside IPv6 (`::ffff:1.2.3.4`), counts as
 * itself. Anything else is passed through unchanged.
 */
export function visitorAddress(ip: string): string {
  const g = ipv6Groups(ip);
  if (!g) return ip;
  const carriesIpv4 = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
  if (carriesIpv4) return `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(':')}::/64`;
}

/**
 * A listener for the daily limits: a salted hash of their address (visitorAddress), a new one
 * every day.
 */
export const visitorId = async (salt: string, day: string, ip: string) => (await sha256(`${salt}\n${day}\n${ip}`)).slice(0, 24);

export const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** The next UTC midnight (ms), when the daily limits start over. */
export const tomorrow = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + 86_400_000;
};

/** Seconds until the next UTC midnight. */
export const untilTomorrow = (now: number) => Math.max(60, Math.ceil((tomorrow(now) - now) / 1000));

/** The lines worth asking about, each once, in the song's order (choruses repeat). */
export function uniqueLines(lines: string[]): string[] {
  return [...new Set(lines.filter(hasLetters))];
}

/** How much a song asks of the AI, for the per-listener daily limit: the characters of its distinct worded lines. */
export const askedChars = (lines: string[]) => uniqueLines(lines).reduce((n, l) => n + l.length, 0);

const wordsOf = (line: string) => new Set(line.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []);

/**
 * The order a song's distinct lines are put to the AI in: the song's own, but with every line
 * that only repeats part of the line before or after it moved to the end.
 *
 * Asked right after the line it repeats, such a line is translated with that line's words in
 * it: "...they saw you crying for me" / "For me they saw you" came back with the crying in
 * both (a real song, 2026-11-23; 12 of 16 tries into French, German, Italian and English).
 * Asked at the end, once the rest of the song is translated, it came back right in 15 of 16,
 * and still agrees with the song (who is speaking, to whom). Asked first, with nothing before
 * it, it got those wrong; a second pass in which the AI checks its own lines fixed it only
 * when the line happened to sit late in the list, and restyled good lines.
 */
export function askOrder(unique: string[], lines: string[]): string[] {
  const worded = lines.filter(hasLetters);
  const last = new Set<string>();
  worded.forEach((l, i) => {
    const mine = wordsOf(l);
    if (mine.size < 2) return;
    for (const other of [worded[i - 1], worded[i + 1]]) {
      if (!other || other === l) continue;
      const theirs = wordsOf(other);
      if (theirs.size > mine.size && [...mine].every((w) => theirs.has(w))) last.add(l);
    }
  });
  return last.size ? [...unique.filter((l) => !last.has(l)), ...unique.filter((l) => last.has(l))] : unique;
}

/** How long to wait for a busy AI before asking again. */
export const BUSY_WAITS_MS = [1500, 4000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Translated =
  | { ok: true; translations: (string | null)[]; input: number; output: number; model: string }
  /** `detail`: what went wrong, for the log and the alerts; `retryAt`: see UpstreamError. */
  | { ok: false; why: 'busy' | 'failed' | 'bad'; input: number; output: number; detail?: string; retryAt?: number };

/**
 * One song through the AI: its distinct lines asked once (in askOrder), the answer put back
 * line for line.
 * A busy AI is waited for twice; an unusable answer (a wrong count, too many empty lines, not
 * a translation into the target language) is asked for once more.
 */
export async function translateLines(req: Request, translate: Translate, busyWaitsMs = BUSY_WAITS_MS): Promise<Translated> {
  const unique = askOrder(uniqueLines(req.lines), req.lines);
  let input = 0;
  let output = 0;
  let waits = 0;
  let detail = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const a = await translate({ language: req.language, target: req.target, lines: unique, attempt });
      input += a.input;
      output += a.output;
      const usableAnswer = usable(a.translations, unique);
      if (usableAnswer && inTargetLanguage(a.translations, unique, req.target)) {
        const byLine = new Map(unique.map((l, i) => [l, lineOk(a.translations[i], l) ? a.translations[i]!.trim() : null]));
        return { ok: true, translations: req.lines.map((l) => byLine.get(l) || null), input, output, model: a.model };
      }
      const why = usableAnswer ? 'not a translation into the target language (unchanged, or another script)' : whyUnusable(a.translations, unique);
      detail = `unusable answer from ${a.model}: ${why}`;
      console.error(`translate: ${detail}, attempt ${attempt + 1} (${req.language ?? '?'} -> ${req.target})`);
    } catch (e) {
      const message = String((e as Error)?.message || e);
      // Every AI resting until a known time (a day spent, keys refused): no waiting here.
      if (e instanceof UpstreamError && e.busy && e.retryAt !== undefined) {
        return { ok: false, why: 'busy', input, output, detail: message, retryAt: e.retryAt };
      }
      if (e instanceof UpstreamError && e.busy && waits < busyWaitsMs.length) {
        await sleep(busyWaitsMs[waits++]!);
        attempt--; // waiting isn't a try
        continue;
      }
      console.error(`translate: ${message}`);
      return { ok: false, why: e instanceof UpstreamError && e.busy ? 'busy' : 'failed', input, output, detail: message };
    }
  }
  return { ok: false, why: 'bad', input, output, detail };
}

/** A translation for this line: a non-empty string, not far longer than its line could need. */
const lineOk = (t: unknown, line: string): t is string => typeof t === 'string' && t.trim().length > 0 && t.length <= line.length * 6 + 80;

/**
 * An answer worth keeping: one translation per line, in order, and at most a few lines without
 * a usable one (they show Google's translation). A wrong count means lines may have shifted:
 * nothing is kept then.
 */
export function usable(out: unknown, lines: string[]): out is string[] {
  if (!Array.isArray(out) || out.length !== lines.length) return false;
  const bad = out.filter((t, i) => !lineOk(t, lines[i]!)).length;
  return bad <= Math.max(1, Math.floor(lines.length / 5));
}

/** Why an answer can't be used, for the log: counts and line numbers, never the lyrics. */
export function whyUnusable(out: unknown, lines: string[]): string {
  if (!Array.isArray(out)) return 'not a list';
  if (out.length !== lines.length) return `${out.length} translations for ${lines.length} lines`;
  const bad = out.map((t, i) => (lineOk(t, lines[i]!) ? -1 : i)).filter((i) => i >= 0);
  return `${bad.length} of ${lines.length} lines unusable (lines ${bad.slice(0, 8).join(', ')})`;
}
