// Which AI translates a song: Workers AI first, then Gemini (docs/ai-provider-plan.md).
//
// The AIs come in groups, asked in order: [Workers AI], then [Gemini key 1 ... key N]. In a
// group the members take turns, one per request, so the work is shared among the keys. An AI
// that is busy, or failed, hands the song to the next. One whose day is spent, whose per-minute
// limit was reached, or whose key was refused is left alone until its rest is over. Its rest is
// kept in the Durable Object's storage, so a restart doesn't forget it.
//
// A second try at a song (`attempt` 1, after an unusable answer) starts with the next group: an
// answer Gemma got wrong is asked of Gemini, and the other way round.
//
// When no AI is left to ask, the request fails as busy if an AI was only busy (the song waits
// its turn); as failed if an AI failed outright (backlog.ts then decides whether the song or the
// AI is at fault); and as busy until the first rest ends if every AI is resting.
import { UpstreamError, type RestWhy, type Translate } from './core';

export interface Provider {
  /** How it is counted and logged: 'workers-ai', 'gemini-3' (never a key). */
  name: string;
  translate: Translate;
}

/** Where rests are kept (sqlstore.ts restStore, or memory in tests). */
export interface RestStore {
  /** Until when this AI rests (ms), or null if it doesn't. */
  restingUntil(name: string): number | null;
  rest(name: string, until: number, why: RestWhy): void;
  /** The AIs resting at `now`, for the daily summary. */
  resting(now: number): { name: string; until: number; why: RestWhy }[];
}

export interface ProviderOptions {
  clock?: () => number;
  /** Told when an AI starts a rest: for the stats, and the log. */
  onRest?: (name: string, why: RestWhy, until: number) => void;
}

export function inOrder(groups: Provider[][], rests: RestStore, o: ProviderOptions = {}): Translate {
  const clock = o.clock ?? Date.now;
  const live = groups.filter((g) => g.length > 0);
  /** Whose turn it is next, per group. */
  const turn = live.map(() => 0);
  return async (req) => {
    const first = (req.attempt ?? 0) % Math.max(1, live.length);
    let busy = 0;
    let failed = 0;
    /** When the first rest ends. */
    let soonest = Infinity;
    let last = '';
    for (let n = 0; n < live.length; n++) {
      const gi = (first + n) % live.length;
      const group = live[gi]!;
      const start = turn[gi]!;
      for (let m = 0; m < group.length; m++) {
        const at = (start + m) % group.length;
        const p = group[at]!;
        const until = rests.restingUntil(p.name);
        if (until !== null && until > clock()) {
          soonest = Math.min(soonest, until);
          continue;
        }
        // The next request starts after the one asked now, so a resting key's turn isn't
        // handed to its neighbour twice.
        turn[gi] = (at + 1) % group.length;
        try {
          return await p.translate(req);
        } catch (e) {
          const err = e instanceof UpstreamError ? e : new UpstreamError(String((e as Error)?.message || e));
          last = `${p.name}: ${err.message}`;
          console.error(`translate: ${last}`);
          if (err.rest) {
            rests.rest(p.name, err.rest.until, err.rest.why);
            o.onRest?.(p.name, err.rest.why, err.rest.until);
            soonest = Math.min(soonest, err.rest.until);
          } else if (err.busy) {
            busy++;
          } else {
            failed++;
          }
        }
      }
    }
    const message = last ? `no AI could translate: ${last}` : 'every AI is resting';
    if (busy) throw new UpstreamError(message, true);
    if (failed) throw new UpstreamError(message);
    // Every AI resting: nothing can be translated before the first rest ends, so the backlog
    // waits until then (said only when that is over a minute off).
    throw new UpstreamError(message, true, undefined, soonest - clock() > 60_000 ? soonest : undefined);
  };
}

/** Rests in memory, for tests (and a Worker without storage). */
export function memoryRests(): RestStore & { all: Map<string, { until: number; why: RestWhy }> } {
  const all = new Map<string, { until: number; why: RestWhy }>();
  return {
    all,
    restingUntil: (name) => all.get(name)?.until ?? null,
    rest: (name, until, why) => { all.set(name, { until, why }); },
    resting: (now) => [...all].filter(([, r]) => r.until > now).map(([name, r]) => ({ name, ...r })),
  };
}
