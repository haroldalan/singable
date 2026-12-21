// The server's counts, in Cloudflare's Workers Analytics Engine (wrangler.jsonc
// `analytics_engine_datasets`, read by `npm run stats`): one data point per request, saying how
// it was answered, one per backlog event (a song queued, translated, given up on...), and one
// each time an AI starts a rest (providers.ts: its day spent, its key refused...).
// Nothing about who asked: no address, no fingerprint of one, no song, no lyrics; only the
// languages, the number of lines and how long it took.
//
// Not the D1 database: a write there per request would reach D1's 100,000 rows a day at
// 100,000 requests, and D1 then fails every query until midnight UTC, translations included.
// Analytics Engine takes 100,000 data points a day on the free plan, as many as Workers takes
// requests, and writing one never slows or fails a request.
//
// The columns, for SQL (scripts/stats.mjs):
//   index1  kind (also blob1)
//   blob1   kind: 'request', 'backlog' or 'provider'
//   blob2   what happened: for a request, how it was answered (OUTCOMES); for the backlog, the
//           event; for a provider, why it rests ('quota', 'minute', 'key-refused')
//   blob3   route: 'lookup', 'translate', 'lyrics' or 'other' (requests only)
//   blob4   the song's language, its primary subtag ('ko', 'ja'), or 'unknown'
//   blob5   the language translated into ('en', 'zh-CN'), or '' when the request didn't say
//   blob6   the model that translated (backlog 'translated'), or the AI resting (provider:
//           'workers-ai', 'gemini-3'); '' otherwise
//   blob7   lyrics only: why a NetEase request failed ('search http 503', 'lyrics timeout'), the
//           last one that did; with blob2 'found' or 'none', the question was answered all the
//           same (asking again worked, or another song had the lyrics). '' otherwise
//   double1 lines in the song (translate requests and backlog events)
//   double2 milliseconds the request took (requests only)
//   double3 AI input tokens, double4 AI output tokens (backlog 'translated' and failures)

/**
 * How a request was answered.
 * lookup:    edge, db (found), edge-none, none (not translated yet), not-served
 * translate: edge, db, ai (found or translated now), queued, gave-up (the AI couldn't, lately),
 *            daily-limit, rate-limited, too-large, refused (bad request), not-served
 * lyrics:    edge, edge-none (the data centre's cache), found, none (NetEase asked now),
 *            upstream-failed (NetEase unreachable), rate-limited, refused, bad-method
 * other:     forbidden (a website), preflight, status, not-found, bad-method
 */
export type Outcome =
  | 'edge' | 'db' | 'edge-none' | 'none' | 'ai' | 'queued' | 'gave-up'
  | 'daily-limit' | 'rate-limited' | 'too-large' | 'refused' | 'not-served' | 'found' | 'upstream-failed'
  | 'forbidden' | 'preflight' | 'status' | 'not-found' | 'bad-method';

export interface Point {
  kind: 'request' | 'backlog' | 'provider';
  what: string;
  route?: 'lookup' | 'translate' | 'lyrics' | 'other';
  language?: string | null;
  target?: string | null;
  lines?: number;
  ms?: number;
  input?: number;
  output?: number;
  model?: string;
  why?: string;
}

export type Recorder = (p: Point) => void;

/** A song's language as counted: its primary subtag, so a client can't invent names. */
export function languageOf(language: string | null | undefined): string {
  return language?.toLowerCase().match(/^[a-z]{2,3}/)?.[0] ?? 'unknown';
}

/** A target language as counted: a language tag's shape, or nothing. */
const targetOf = (target: string | null | undefined) =>
  target && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,2}$/.test(target) ? target : '';

/** Writes to the dataset when it is bound; never throws (a count must not fail a request). */
export function analytics(dataset: AnalyticsEngineDataset | undefined): Recorder {
  return (p) => {
    if (!dataset) return;
    try {
      dataset.writeDataPoint({
        indexes: [p.kind],
        blobs: [p.kind, p.what, p.route ?? '', languageOf(p.language), targetOf(p.target), p.model ?? '', p.why ?? ''],
        doubles: [p.lines ?? 0, p.ms ?? 0, p.input ?? 0, p.output ?? 0],
      });
    } catch (e) {
      console.error(`stats: ${String((e as Error)?.message || e)}`);
    }
  };
}
