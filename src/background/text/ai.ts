// AI translations, from Singable's translation server (server/ in this repository):
// an AI model (server/src/providers.ts). AI read far better than Google in blind tests from
// 2026-11-11 (DeepSeek); the models now used were chosen in another on 2026-11-30 (Gemma 4,
// then Gemini). Each song is translated once for everyone and cached there.
//
// Two questions are put to the server:
// - when a song's lyrics load, "is this song translated?" (aiLookup): by a fingerprint of its
//   lines, never the lines. A song the server has needs no translation from Google at all.
// - when its lyrics are on screen and it isn't, "translate it" (aiTranslate): the lines. A song
//   the server can't translate at once joins its backlog ("queued"): Google's translation
//   stays, and the song is asked about again the next time it plays (at most every 10
//   minutes), by when it is usually ready.
//
// The server also decides which languages it translates into: the extension keeps no list.
// It asks for the listener's language, and a server that doesn't serve it says so once
// ("target language not served"), which is remembered for a day. A language added on the
// server reaches everyone within that day, with no update of the extension.
//
// The server answers the extension through CORS, so it needs no host permission.
import { cacheGet, cacheSet } from '../cache';
import { hash } from '../../shared/hash';
import { sameWords } from '../../shared/lineMix';
import { fingerprint } from '../../shared/fingerprint';
import { recordHealth } from '../health';
import { loadPause, nextPause, savePause, type Pause } from './pause';
import { chineseIntoChinese, sentenceCase, translationNeeded } from './process';
import { respelled } from './respelled';
import type { AiResult } from '../../shared/types';
import { AI_SERVER } from '../../shared/ai';

/**
 * Kept on this device for a week, not Google's 60 days: the server keeps every song, so asking
 * again is quick, and a better prompt on the server reaches songs played before it.
 */
const TTL = 7 * 24 * 3600_000;
/** A song the server refuses (too long, no words, or one the AI couldn't translate): not asked about again for a day. */
const REFUSED_TTL = 24 * 3600_000;
/** A queued song is asked about again after this long at the soonest. */
export const QUEUED_RECHECK_MS = 10 * 60_000;
/** How long this device remembers sending a song to the backlog. */
const SENT_TTL = 7 * 24 * 3600_000;
/**
 * How long this device remembers that the server has no translation for a song: replays
 * don't ask again. (Opening its lyrics asks for the translation itself, whatever this says.)
 */
export const NONE_TTL = 6 * 3600_000;
/**
 * How long this device remembers that the server doesn't translate into a language: nothing
 * is asked for that language meanwhile, and one added on the server is found within the day.
 */
export const UNSERVED_TTL = 24 * 3600_000;
/** What the server answers for a language it doesn't translate into. */
const NOT_SERVED = 422;
const TIMEOUT_MS = 40_000;
/** A lookup reads a cache: an answer that takes longer than this isn't coming. */
const LOOKUP_TIMEOUT_MS = 5_000;

let pause: Pause | null = null;
async function currentPause(): Promise<Pause> {
  return (pause ??= await loadPause('ai'));
}
function setPause(p: Pause) {
  pause = p;
  savePause('ai', p);
}

/** For tests. */
export function resetAiPause() {
  pause = null;
}

export interface AiOptions {
  server?: string;
  fetch?: typeof fetch;
}

type Song = { lines: string[]; target: string; language?: string | null };

/** A song's translation as kept on this device. */
interface Kept {
  lines: (string | null)[];
  gaps: number;
}

const unservedKey = (target: string) => `ai-unserved:${target}`;

/** Whether the server translates into this language, as far as this device knows (it has not said no). */
export async function aiServes(target: string): Promise<boolean> {
  return !(await cacheGet<boolean>(unservedKey(target)));
}

/** The server said it doesn't translate into this language: not asked again for a day. */
async function notServed(target: string, p: Pause): Promise<AiResult> {
  answered(p);
  await cacheSet(unservedKey(target), true, UNSERVED_TTL);
  return { unavailable: 'unsupported' };
}

/** Whether the server is asked about this song at all, and where its answer is kept. */
async function plan(req: Song, o: AiOptions): Promise<{ server: string; key: string } | AiResult> {
  const server = (o.server ?? AI_SERVER).replace(/\/$/, '');
  if (!server) return { unavailable: 'off' };
  // Already in the target language: nothing to ask (the same check Google's translation makes).
  if (!translationNeeded(req.lines, req.language, req.target)) return { unavailable: 'same' };
  // A Mandarin song into Chinese: Google's translation is the script, the AI has nothing to add.
  if (chineseIntoChinese(req.lines, req.language, req.target)) return { unavailable: 'same' };
  if (!(await aiServes(req.target))) return { unavailable: 'unsupported' };
  return { server, key: `ai2:${req.target}:${hash(req.lines.join('\n'))}` };
}

/** Wait before asking again: as long as the server says, at least the usual 1, 2, 4 ... minutes. */
function backOff(p: Pause, detail: string, retryAfter?: number): AiResult {
  const next = nextPause(p.strikes);
  setPause({ until: Math.max(next.until, retryAfter ? Date.now() + retryAfter * 1000 : 0), strikes: next.strikes });
  recordHealth('ai', false, detail);
  return { unavailable: 'paused', detail };
}

function answered(p: Pause) {
  if (p.strikes) setPause({ until: 0, strikes: 0 });
  recordHealth('ai', true);
}

const isTimeout = (e: unknown) => (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
const retryAfter = (res: Response) => {
  const after = Number(res.headers.get('retry-after'));
  return Number.isFinite(after) && after > 0 ? after : undefined;
};

/**
 * The server's answer for a song, line for line, as it is shown and kept. A line the AI kept
 * as it is (an English line in a Korean song) has no translation. `gaps`: lines with words
 * the AI gave nothing for, or only spelled out in the other script (respelled.ts); a song with
 * gaps still needs Google's translation, to fill them.
 */
function keep(key: string, answer: unknown[], lines: string[]): Promise<Kept> {
  let gaps = 0;
  const out = answer.map((x, i) => {
    let text = typeof x === 'string' ? x.trim() : '';
    // The line's own words in other letters: no translation, and Google's shows for it.
    if (text && respelled(text, lines[i])) text = '';
    if (!text && /\p{L}/u.test(lines[i])) gaps++;
    return text && !sameWords(text, lines[i]) ? sentenceCase(text) : null;
  });
  const kept = { lines: out, gaps };
  return cacheSet(key, kept, TTL).then(() => kept);
}

const result = (k: Kept): AiResult => ({ translated: k.lines, gaps: k.gaps });

/**
 * Whether the server already has this song's translation, asked by fingerprint when the
 * song's lyrics load. Never sends the lines and never starts a translation: a song the
 * server doesn't have ('untranslated') is translated when its lyrics are opened (aiTranslate).
 */
export async function aiLookup(req: Song, o: AiOptions = {}): Promise<AiResult> {
  const at = await plan(req, o);
  if (!('key' in at)) return at;
  const { server, key } = at;
  const cached = await cacheGet<Kept>(key);
  if (cached) return result(cached);
  if (await cacheGet<boolean>(`no:${key}`)) return { unavailable: 'refused' };
  if (await cacheGet<boolean>(`none:${key}`)) return { unavailable: 'untranslated' };
  const p = await currentPause();
  if (Date.now() < p.until) return { unavailable: 'paused' };

  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(`${server}/v1/translation/${encodeURIComponent(req.target)}/${await fingerprint(req.lines)}`, {
      credentials: 'omit',
      // This device keeps the answers itself (a translation for a week, "none" for six
      // hours, both gone with Clear cache); the browser's own cache would only replay a
      // "none" from before the song was translated (seen live, 2026-11-14).
      cache: 'no-store',
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
  } catch (e) {
    // Slow this once: Google is asked meanwhile, and the song's lyrics on screen ask again.
    if (isTimeout(e)) return { unavailable: 'failed', detail: 'no answer in time' };
    return backOff(p, `translation server unreachable: ${String((e as Error)?.message || e)}`);
  }
  if (res.status === 429 || res.status >= 500) return backOff(p, `translation server HTTP ${res.status}`, retryAfter(res));
  if (res.status === NOT_SERVED) return notServed(req.target, p);
  const j = res.ok ? ((await res.json().catch(() => undefined)) as { translations?: unknown } | undefined) : undefined;
  const tr = j?.translations;
  if (tr === null) {
    answered(p);
    await cacheSet(`none:${key}`, true, NONE_TTL);
    return { unavailable: 'untranslated' };
  }
  // A translation of another length is for other lines (it can't be, by its fingerprint); a
  // server that doesn't know this question (an older one) isn't asked it again for a while.
  if (!Array.isArray(tr) || tr.length !== req.lines.length) {
    await cacheSet(`none:${key}`, true, NONE_TTL);
    return { unavailable: 'failed', detail: res.ok ? 'bad answer' : `HTTP ${res.status}` };
  }
  answered(p);
  return result(await keep(key, tr, req.lines));
}

/** The AI's translation of a song's lines, line for line (null: no translation for that line). */
export async function aiTranslate(req: Song, o: AiOptions = {}): Promise<AiResult> {
  const at = await plan(req, o);
  if (!('key' in at)) return at;
  const { server, key } = at;
  const cached = await cacheGet<Kept>(key);
  if (cached) return result(cached);
  if (await cacheGet<boolean>(`no:${key}`)) return { unavailable: 'refused' };
  // In the server's backlog: not asked about again until it has had time to be translated.
  const sentAt = await cacheGet<number>(`sent:${key}`);
  if (sentAt && Date.now() - sentAt < QUEUED_RECHECK_MS) return { unavailable: 'queued' };

  const p = await currentPause();
  if (Date.now() < p.until) return { unavailable: 'paused' };

  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(`${server}/v1/translate`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ v: 1, target: req.target, language: req.language ?? null, lines: req.lines }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    // Our own time limit, not an outage: the server is still translating this song (a slow
    // answer from the AI), and keeps the result. Asked about again later, like a queued song;
    // other songs are asked as usual.
    if (isTimeout(e)) {
      await cacheSet(`sent:${key}`, Date.now(), SENT_TTL);
      return { unavailable: 'queued', detail: 'no answer in time' };
    }
    return backOff(p, `translation server unreachable: ${String((e as Error)?.message || e)}`);
  }
  // Not translated yet: it waits in the server's backlog.
  if (res.status === 202) {
    answered(p);
    await cacheSet(`sent:${key}`, Date.now(), SENT_TTL);
    return { unavailable: 'queued' };
  }
  if (res.status === 429 || res.status >= 500) return backOff(p, `translation server HTTP ${res.status}`, retryAfter(res));
  if (res.status === NOT_SERVED) return notServed(req.target, p);
  if (!res.ok) {
    // The song itself is the problem (too long, nothing to translate, or the AI couldn't
    // translate it: 409): this song only.
    await cacheSet(`no:${key}`, true, REFUSED_TTL);
    return { unavailable: 'refused', detail: `HTTP ${res.status}` };
  }
  const j = (await res.json().catch(() => null)) as { translations?: unknown } | null;
  const tr = j?.translations;
  if (!Array.isArray(tr) || tr.length !== req.lines.length) {
    recordHealth('ai', false, 'translation server answered badly');
    return { unavailable: 'failed', detail: 'bad answer' };
  }
  answered(p);
  return result(await keep(key, tr, req.lines));
}
