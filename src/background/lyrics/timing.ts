// Word timing for lyrics that come without it (Spotify's own, most often): Unison's, when it
// has the song timed word by word, laid onto the lines on screen (wordAlign.ts). Only the
// timing is taken; the lines shown stay the ones they were. Asked only while Word by word is
// on (the content script decides).
import type { LyricsCredit, TimedWord, TrackMeta } from '../../shared/types';
import { alignWords, type TimedLine } from '../../shared/wordAlign';
import { cacheGet, cacheSet, once } from '../cache';
import { hash } from '../../shared/hash';
import { unison } from './unison';

/** Unison's word-timed copy of a song, as kept. */
interface Kept { lines: TimedLine[]; words: TimedWord[][]; credit: LyricsCredit }
interface Stored { u: Kept | null; at: number; complete: boolean }

/** A word-timed copy rarely changes. */
const FOUND_TTL = 30 * 24 * 3600_000;
/** Unison grows: a song it doesn't have timed is asked about again after a week. */
const NONE_TTL = 7 * 24 * 3600_000;
/** Unison couldn't be reached: ask again soon. */
const UNREACHABLE_TTL = 30 * 60_000;

const timingKey = (meta: TrackMeta) => `wt1:${meta.id}:${hash(`${meta.name}\n${meta.artists.join(',')}\n${Math.round(meta.durationMs / 1000)}`)}`;

/** Unison's word-timed copy of the song, from the cache when fresh. */
function timedCopy(meta: TrackMeta, ask: typeof unison, now: number): Promise<Kept | null> {
  const key = timingKey(meta);
  return once(key, async () => {
    const cached = await cacheGet<Stored>(key);
    if (cached && now - cached.at < (cached.u ? FOUND_TTL : cached.complete ? NONE_TTL : UNREACHABLE_TTL)) return cached.u;
    let u: Kept | null = null;
    let complete = true;
    try {
      const found = await ask(meta);
      if (found?.synced && found.words) u = { lines: found.lines, words: found.words, credit: found.credit };
    } catch {
      complete = false;
    }
    // A copy from before stands in while Unison can't be reached.
    const keep = u ?? (complete ? null : cached?.u ?? null);
    await cacheSet<Stored>(key, { u: keep, at: now, complete }, FOUND_TTL);
    return keep;
  });
}

/**
 * Per shown line, its words with their times (an empty list: no timing for that line), and
 * who to credit; null when Unison has no word timing for the song, or none of it fits.
 */
export async function wordTiming(
  req: { meta: TrackMeta; lines: TimedLine[]; ownClock?: boolean },
  ask: typeof unison = unison,
  now = Date.now(),
): Promise<{ words: TimedWord[][]; credit: LyricsCredit } | null> {
  const copy = await timedCopy(req.meta, ask, now);
  if (!copy) return null;
  const { words } = alignWords(req.lines, copy, !!req.ownClock);
  if (!words.some(Boolean)) return null;
  return { words: words.map((w) => w ?? []), credit: copy.credit };
}
