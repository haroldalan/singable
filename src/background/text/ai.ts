// AI translations, from Spotify Karaoke's translation server (server/ in this repository):
// DeepSeek, which in a blind test (2026-11-11) read far better than Google on Tamil and Hindi
// and better on Korean, Japanese and Spanish. Each song is translated once for everyone and
// cached there. They take over from Google's translation, which shows first.
//
// A song the server hasn't translated yet joins its backlog ("queued"): Google's translation
// stays, and the song is asked about again the next time it plays (at most every 10 minutes),
// by when it is usually ready.
//
// The server answers the extension through CORS, so it needs no host permission.
import { cacheGet, cacheSet } from '../cache';
import { hash } from '../../shared/hash';
import { sameWords } from '../../shared/lineMix';
import { recordHealth } from '../health';
import { loadPause, nextPause, savePause, type Pause } from './pause';
import { sentenceCase, translationNeeded } from './process';
import type { AiResult } from '../../shared/types';
import { AI_SERVER, AI_TARGETS } from '../../shared/ai';

/**
 * Kept on this device for a week, not Google's 60 days: the server keeps every song, so asking
 * again is quick, and a better prompt on the server reaches songs played before it.
 */
const TTL = 7 * 24 * 3600_000;
/** A song the server refuses (too long, no words): not asked about again for a day. */
const REFUSED_TTL = 24 * 3600_000;
/** A queued song is asked about again after this long at the soonest. */
export const QUEUED_RECHECK_MS = 10 * 60_000;
/** How long this device remembers sending a song to the backlog. */
const SENT_TTL = 7 * 24 * 3600_000;
const TIMEOUT_MS = 40_000;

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

/** The AI's translation of a song's lines, line for line (null: no translation for that line). */
export async function aiTranslate(
  req: { lines: string[]; target: string; language?: string | null },
  o: AiOptions = {},
): Promise<AiResult> {
  const server = (o.server ?? AI_SERVER).replace(/\/$/, '');
  if (!server) return { unavailable: 'off' };
  if (!AI_TARGETS.includes(req.target)) return { unavailable: 'unsupported' };
  // Already in the target language: nothing to ask (the same check Google's translation makes).
  if (!translationNeeded(req.lines, req.language, req.target)) return { unavailable: 'same' };
  const key = `ai1:${req.target}:${hash(req.lines.join('\n'))}`;
  const cached = await cacheGet<(string | null)[]>(key);
  if (cached) return { translated: cached };
  if (await cacheGet<boolean>(`no:${key}`)) return { unavailable: 'refused' };
  // In the server's backlog: not asked about again until it has had time to be translated.
  const sentAt = await cacheGet<number>(`sent:${key}`);
  if (sentAt && Date.now() - sentAt < QUEUED_RECHECK_MS) return { unavailable: 'queued' };

  const p = await currentPause();
  if (Date.now() < p.until) return { unavailable: 'paused' };

  /** Wait before asking again: as long as the server says, at least the usual 1, 2, 4 ... minutes. */
  const backOff = (detail: string, retryAfter?: number): AiResult => {
    const next = nextPause(p.strikes);
    setPause({ until: Math.max(next.until, retryAfter ? Date.now() + retryAfter * 1000 : 0), strikes: next.strikes });
    recordHealth('ai', false, detail);
    return { unavailable: 'paused', detail };
  };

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
    if ((e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError') {
      await cacheSet(`sent:${key}`, Date.now(), SENT_TTL);
      return { unavailable: 'queued', detail: 'no answer in time' };
    }
    return backOff(`translation server unreachable: ${String((e as Error)?.message || e)}`);
  }
  // Not translated yet: it waits in the server's backlog.
  if (res.status === 202) {
    if (p.strikes) setPause({ until: 0, strikes: 0 });
    recordHealth('ai', true);
    await cacheSet(`sent:${key}`, Date.now(), SENT_TTL);
    return { unavailable: 'queued' };
  }
  if (res.status === 429 || res.status >= 500) {
    const after = Number(res.headers.get('retry-after'));
    return backOff(`translation server HTTP ${res.status}`, Number.isFinite(after) && after > 0 ? after : undefined);
  }
  if (!res.ok) {
    // The song itself is the problem (too long, nothing to translate): this song only.
    await cacheSet(`no:${key}`, true, REFUSED_TTL);
    return { unavailable: 'refused', detail: `HTTP ${res.status}` };
  }
  const j = (await res.json().catch(() => null)) as { translations?: unknown } | null;
  const tr = j?.translations;
  if (!Array.isArray(tr) || tr.length !== req.lines.length) {
    recordHealth('ai', false, 'translation server answered badly');
    return { unavailable: 'failed', detail: 'bad answer' };
  }
  if (p.strikes) setPause({ until: 0, strikes: 0 });
  recordHealth('ai', true);
  // A line the AI kept as it is (an English line in a Korean song) has no translation.
  const out = tr.map((x, i) => (typeof x === 'string' && x.trim() && !sameWords(x, req.lines[i]) ? sentenceCase(x.trim()) : null));
  await cacheSet(key, out, TTL);
  return { translated: out };
}
