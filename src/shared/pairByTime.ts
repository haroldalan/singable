// Spotify's romanized line for each line of a restored copy with its own timing: the one that
// starts closest to it (within 1.5 s, each used once). A copy that matches Spotify's lines one
// for one is paired by place instead (NativeResult.overlay). Used to keep the English words of
// Spotify's line in our romanization ("why", not "oy").
import type { LyricLine } from './types';

const NEAR_MS = 1500;

/** For each of `ours`, Spotify's line that starts with it, or '' (no line near it, or unsynced). */
export function pairByTime(ours: LyricLine[], theirs: string[], times: number[]): string[] {
  const used = new Set<number>();
  const synced = ours.some((l) => l.startMs > 0) && times.some((t) => t > 0);
  return ours.map((l) => {
    if (!synced) return '';
    let best = -1;
    for (let j = 0; j < theirs.length; j++) {
      if (used.has(j)) continue;
      const d = Math.abs((times[j] ?? 0) - l.startMs);
      if (d <= NEAR_MS && (best < 0 || d < Math.abs((times[best] ?? 0) - l.startMs))) best = j;
    }
    if (best < 0) return '';
    used.add(best);
    return theirs[best];
  });
}
