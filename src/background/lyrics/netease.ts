// NetEase Cloud Music (music.163.com): synced lyrics for songs no other source has, mostly new
// anime and J-pop songs Spotify has no lyrics for (docs/lyrics-benchmark.md, 2026-12-19: 17 of
// the 21 nobody else had). The last place looked: asked only when YouTube Music, Unison and
// LRCLIB have no synced copy (find.ts).
//
// Through Singable's server (server/src/lyrics.ts): NetEase answers no request from an
// extension, and reaching it directly would need a new permission, which Chrome asks every
// user to approve before the extension works again. The server sends back NetEase's songs of
// about the same length, with their lyrics; which one is this song is decided here, by the
// matcher every source goes through.
import type { LyricLine, TrackMeta } from '../../shared/types';
import { AI_SERVER } from '../../shared/ai';
import { bestMatch } from './match';
import { parseLrc } from './lrc';

export interface NeteaseCandidate {
  title: string;
  artist: string;
  durationS: number;
  lrc: string;
}

export interface NeteaseLyrics {
  lines: LyricLine[];
  synced: true;
  source: string;
}

/**
 * The credits NetEase puts in the lyrics, before the first line and sometimes after the last:
 * "作词 : …", "作曲 : …", "编曲 : …", "Producer : …". A word naming the job, then a colon.
 */
const CREDIT = /^\s*(作词|作詞|作曲|编曲|編曲|词|詞|曲|制作人|製作人|监制|監製|制作|製作|出品|发行|發行|企划|企劃|策划|策劃|统筹|統籌|混音|母带|母帶|录音|錄音|和声|和聲|吉他|贝斯|貝斯|鼓|键盘|鍵盤|弦乐|弦樂|op|sp|lyrics?|lyricist|composer|composed|written|arranged|arranger|arrangement|producer|produced|mix(?:ed|ing)?|master(?:ed|ing)?|vocals?)(?:\s+by)?\s*[:：]/i;

/** A candidate's lines without NetEase's credits; null when what is left isn't synced lyrics. */
export function linesOf(c: NeteaseCandidate): LyricLine[] | null {
  const lines = parseLrc(c.lrc).filter((l) => !CREDIT.test(l.text));
  const sung = lines.filter((l) => l.text);
  if (sung.length < 4 || !sung.some((l) => l.startMs > 0)) return null;
  // Blank lines before the first sung one are NetEase's spacing, not instrumental breaks.
  return lines.slice(lines.indexOf(sung[0]!));
}

/** The question for the server: the song as Spotify names it, its first artist, its length. */
export function askOf(meta: TrackMeta): URLSearchParams | null {
  const duration = Math.round(meta.durationMs / 1000);
  if (!meta.name || !duration) return null;
  return new URLSearchParams({ title: meta.name, artist: meta.artists[0] ?? '', duration: String(duration) });
}

/**
 * NetEase's synced lyrics for this song, or null when it has none the matcher takes. Throws when
 * the server or NetEase can't be reached, so "not found" isn't taken as final (find.ts).
 */
export async function netease(meta: TrackMeta, fetchImpl: typeof fetch = fetch, server: string = AI_SERVER): Promise<NeteaseLyrics | null> {
  const base = server.replace(/\/$/, '');
  const q = askOf(meta);
  if (!base || !q) return null;
  const res = await fetchImpl(`${base}/v1/lyrics?${q}`, {
    credentials: 'omit',
    ...(typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(12_000) } : {}),
  });
  if (!res.ok) throw new Error(`NetEase via the server: HTTP ${res.status}`);
  const body = (await res.json()) as { candidates?: unknown };
  const candidates = (Array.isArray(body.candidates) ? body.candidates : []).filter(
    (c): c is NeteaseCandidate => !!c && typeof c.title === 'string' && typeof c.artist === 'string' && typeof c.durationS === 'number' && typeof c.lrc === 'string',
  );
  const usable = candidates.map((c) => ({ ...c, lines: linesOf(c) })).filter((c): c is NeteaseCandidate & { lines: LyricLine[] } => !!c.lines);
  const best = bestMatch(meta, usable);
  return best ? { lines: best.lines, synced: true, source: 'NetEase' } : null;
}
