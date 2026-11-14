// Are two sets of lyrics the same song's words? A copy found by a song's title, artist and
// length is usually the song, but not always (another song of that name and length, a cover
// with other words): where Spotify has the lyrics too, the copy's words are compared to them
// before it takes their place.
//
// The whole text is compared, not line by line: two transcriptions of one song break their
// lines differently and write a chorus once or every time. Runs of four letters (spaces,
// punctuation and case left out) as a set. Measured on LRCLIB copies of 29 songs in ten
// languages (2026-11-14): two copies of one song share 0.86 to 1.0 of their runs (0.67 for a
// Chinese song in simplified and in traditional characters); two different songs in one
// language share at most 0.19.

/** How long a run of letters is. */
const RUN = 4;
/** At least this share of Spotify's runs must be in the copy. */
export const COVER_MIN = 0.6;
/** At least this share of the copy's own runs must be in Spotify's: not a medley, not another version with much more in it. */
export const OWN_MIN = 0.5;
/** Fewer distinct runs than this is too little to judge by (a few words, an instrumental with a spoken line). */
export const RUNS_MIN = 40;

const letters = (lines: string[]) => lines.join(' ').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function runs(text: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + RUN <= text.length; i++) out.add(text.slice(i, i + RUN));
  return out;
}

function shareIn(a: Set<string>, b: Set<string>): number {
  if (!a.size) return 0;
  let n = 0;
  for (const g of a) if (b.has(g)) n++;
  return n / a.size;
}

export interface LyricsOverlap {
  /** Share of the first text's runs found in the second. */
  cover: number;
  /** Share of the second text's runs found in the first. */
  own: number;
  /** Distinct runs in the shorter of the two. */
  runs: number;
}

export function lyricsOverlap(a: string[], b: string[]): LyricsOverlap {
  const A = runs(letters(a));
  const B = runs(letters(b));
  return { cover: shareIn(A, B), own: shareIn(B, A), runs: Math.min(A.size, B.size) };
}

/** Whether `copy` is the lyrics Spotify has (`spotify`), in the same script. Too little text to tell: no. */
export function sameLyrics(spotify: string[], copy: string[]): boolean {
  const o = lyricsOverlap(spotify, copy);
  return o.runs >= RUNS_MIN && o.cover >= COVER_MIN && o.own >= OWN_MIN;
}
