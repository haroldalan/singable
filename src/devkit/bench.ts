// The dev kit's lyrics benchmark (tools/live/bench.mjs): for one song, what Spotify has, what
// our lyrics search would find if Spotify had nothing (every source asked, nothing cached or
// written), what a candidate source would add (NetEase, fetched by the runner), and whether
// each copy is this song's lyrics, judged against Spotify's own where it has them: by their
// words (in Latin letters when the two are in different scripts) and by their line times.
// Answers with numbers only: no lyrics leave the extension.
import type { TrackMeta } from '../shared/types';
import { searchLyrics, type Sources } from '../background/lyrics/find';
import { lrclib } from '../background/lyrics/lrclib';
import { ytm } from '../background/lyrics/ytm';
import { unison } from '../background/lyrics/unison';
import { parseLrc, plainLines } from '../background/lyrics/lrc';
import { isMatch } from '../background/lyrics/match';
import { expectedScript, scriptShare, type Script } from '../shared/scripts';
import { lyricsOverlap } from '../shared/sameLyrics';
import { romanizeLinesDetailed } from '../background/text/romanize';
import { romanizedShare } from '../shared/lineMix';

export interface BenchSpotify {
  /** The page's kind for Spotify's lyrics ('spotify', or 'restored' when we put the original script in their place). */
  kind: string;
  lines: string[];
  /** Line start times (ms), when Spotify's lyrics are synced. */
  times?: number[];
}

export interface NeteaseCandidate {
  id: number;
  title: string;
  artist: string;
  durationS: number;
  /** The song's LRC as NetEase gave it. */
  lrc: string;
}

interface Copy {
  lines: { text: string; startMs: number }[];
  synced: boolean;
}

const worded = (lines: string[]) => lines.filter((t) => /\p{L}/u.test(t));

/** Share of worded lines mostly in `script` (null: the song's script is Latin or unknown). */
function inScript(lines: string[], script: Script | null): number | null {
  if (!script) return null;
  const w = worded(lines);
  return w.length ? Math.round((w.filter((t) => scriptShare(t, script) >= 0.5).length / w.length) * 100) / 100 : 0;
}

const NO_GOOGLE = { google: async () => null };

/** The lines in Latin letters, by our local engines (no Google): to compare a copy in the song's script with romanized lines. */
async function latin(lines: string[], script: Script, language: string | null): Promise<string[]> {
  const r = await romanizeLinesDetailed(lines, script, { ...NO_GOOGLE, language });
  return lines.map((l, i) => r.lines[i] ?? l);
}

/** Share of Spotify's worded line starts that the copy has a line start for within a second. */
function timing(spotify: BenchSpotify, copy: Copy): number | null {
  if (!spotify.times || !copy.synced) return null;
  const starts = spotify.lines.flatMap((t, i) => (/\p{L}/u.test(t) && spotify.times![i] != null ? [spotify.times![i]] : []));
  const theirs = copy.lines.filter((l) => /\p{L}/u.test(l.text)).map((l) => l.startMs);
  if (!starts.length || !theirs.length) return null;
  const near = starts.filter((s) => theirs.some((t) => Math.abs(t - s) <= 1000)).length;
  return Math.round((near / starts.length) * 100) / 100;
}

async function against(spotify: BenchSpotify | null, copy: Copy, script: Script | null, language: string | null) {
  if (!spotify?.lines.length) return null;
  const a = spotify.lines;
  const b = copy.lines.map((l) => l.text);
  const aNative = script ? (inScript(a, script) ?? 0) >= 0.5 : true;
  const bNative = script ? (inScript(b, script) ?? 0) >= 0.5 : true;
  let via: 'as is' | 'latin' = 'as is';
  let o = lyricsOverlap(a, b);
  if (script && aNative !== bNative) {
    via = 'latin';
    o = lyricsOverlap(aNative ? await latin(a, script, language) : a, bNative ? await latin(b, script, language) : b);
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return { via, cover: r2(o.cover), own: r2(o.own), runs: o.runs, timing: timing(spotify, copy) };
}

async function describe(name: string, copy: Copy | null, spotify: BenchSpotify | null, script: Script | null, language: string | null) {
  if (!copy || !worded(copy.lines.map((l) => l.text)).length) return { source: name, has: false };
  const texts = copy.lines.map((l) => l.text);
  return {
    source: name,
    has: true,
    synced: copy.synced,
    lines: worded(texts).length,
    inScript: inScript(texts, script),
    vsSpotify: await against(spotify, copy, script, language),
  };
}

const settled = <T>(r: PromiseSettledResult<T>): Promise<T> => (r.status === 'fulfilled' ? Promise.resolve(r.value) : Promise.reject(r.reason));
const failure = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? String((r.reason as Error)?.message ?? r.reason) : null);

export async function benchSong(args: { meta: TrackMeta; spotify: BenchSpotify | null; netease?: NeteaseCandidate[] }) {
  const meta = { ...args.meta, hasLyrics: false };
  const script = expectedScript(meta.languages);
  const language = meta.languages[0] ?? null;
  const spotify = args.spotify;
  const ms: Record<string, number> = {};
  const timed = <T>(name: string, p: Promise<T>) => {
    const t = performance.now();
    return p.finally(() => { ms[name] = Math.round(performance.now() - t); });
  };
  const [lr, yt, un] = await Promise.allSettled([
    timed('lrclib', lrclib(meta)),
    timed('ytm', ytm(meta)),
    timed('unison', unison(meta)),
  ]);
  // Our search's own choice among the answers it got (no second request, nothing cached).
  const sources: Sources = { lrclib: () => settled(lr), ytm: () => settled(yt), unison: () => settled(un) };
  const { found, complete } = await searchLyrics(meta, sources);

  const lrCopy: Copy | null = lr.status === 'fulfilled' && lr.value
    ? (lr.value.synced ? { lines: parseLrc(lr.value.synced), synced: true } : lr.value.plain ? { lines: plainLines(lr.value.plain), synced: false } : null)
    : null;
  const ytCopy: Copy | null = yt.status === 'fulfilled' && yt.value ? { lines: yt.value.lines, synced: yt.value.synced } : null;
  const unCopy: Copy | null = un.status === 'fulfilled' && un.value ? { lines: un.value.lines, synced: un.value.synced } : null;

  // NetEase: the first candidate our matcher takes, synced first.
  const matched = (args.netease ?? []).filter((c) => isMatch(meta, { title: c.title, artist: c.artist, durationS: c.durationS }));
  const timedLrc = (c: NeteaseCandidate) => /\[\d+:\d+(\.\d+)?\]/.test(c.lrc);
  const pick = matched.find(timedLrc) ?? matched.find((c) => c.lrc.trim()) ?? null;
  const neCopy: Copy | null = pick ? (timedLrc(pick) ? { lines: parseLrc(pick.lrc), synced: true } : { lines: plainLines(pick.lrc), synced: false }) : null;

  return {
    script,
    complete,
    failed: { lrclib: failure(lr), ytm: failure(yt), unison: failure(un) },
    ms,
    spotify: spotify
      ? { kind: spotify.kind, synced: !!spotify.times, lines: worded(spotify.lines).length, inScript: inScript(spotify.lines, script), romanized: Math.round(romanizedShare(spotify.lines) * 100) / 100 }
      : null,
    ours: found
      ? { ...(await describe(found.source, { lines: found.lines, synced: found.synced }, spotify, script, language)), source: found.source }
      : { source: null, has: false },
    each: await Promise.all([
      describe('YouTube Music', ytCopy, spotify, script, language),
      describe('Unison', unCopy, spotify, script, language),
      describe('LRCLIB', lrCopy, spotify, script, language),
    ]),
    netease: {
      candidates: args.netease?.length ?? 0,
      matched: matched.length,
      // What our matcher turned down (names only): to tell a NetEase miss from a matcher miss.
      rejected: (args.netease ?? []).filter((c) => !matched.includes(c)).map((c) => ({ title: c.title, artist: c.artist, durationS: c.durationS })),
      ...(await describe('NetEase', neCopy, spotify, script, language)),
    },
  };
}
