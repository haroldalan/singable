// The Worker's bindings and settings (wrangler.jsonc, plus the two secrets).
import type { Config } from './core';
import type { Translator } from './translator';

export interface Env {
  DB: D1Database;
  TRANSLATOR: DurableObjectNamespace<Translator>;
  /** The AI service's key (a secret: `wrangler secret put API_KEY`). */
  API_KEY: string;
  /** Salt for the daily listener fingerprint (a secret: `wrangler secret put IP_SALT`). */
  IP_SALT: string;
  API_BASE: string;
  MODEL: string;
  /** Comma-separated language codes, e.g. "en,es", or "*" for every language the extension offers. */
  TARGETS: string;
  DAILY_OUTPUT_TOKENS: string;
  DAILY_SONGS_PER_VISITOR: string;
  /** Characters of new songs one address may add per UTC day; unset or "0": no limit. */
  DAILY_CHARS_PER_VISITOR?: string;
  /** Songs translated at the same time: what the AI key allows. */
  CONCURRENCY: string;
  /** The server's counts (wrangler.jsonc `analytics_engine_datasets`, stats.ts); without it nothing is counted. */
  STATS?: AnalyticsEngineDataset;
  /** Requests per minute per listener (wrangler.jsonc `ratelimits`); without it nothing is limited. */
  RATE_LIMITER?: RateLimit;
}

export function configFrom(env: Env): Config {
  return {
    targets: env.TARGETS.split(',').map((t) => t.trim()).filter(Boolean),
    dailyOutputTokens: Number(env.DAILY_OUTPUT_TOKENS) || 0,
    dailySongsPerVisitor: Number(env.DAILY_SONGS_PER_VISITOR) || 0,
    dailyCharsPerVisitor: Math.max(0, Number(env.DAILY_CHARS_PER_VISITOR) || 0),
    concurrency: Math.max(1, Number(env.CONCURRENCY) || 2),
    model: env.MODEL,
  };
}
