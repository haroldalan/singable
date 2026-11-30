// The Worker's bindings and settings (wrangler.jsonc, plus the two secrets).
import type { Config } from './core';
import type { Translator } from './translator';
import type { AiBinding } from './workersai';

export interface Env {
  DB: D1Database;
  TRANSLATOR: DurableObjectNamespace<Translator>;
  /** Workers AI (wrangler.jsonc `ai`): the first AI (workersai.ts). Without it, only Gemini. */
  AI?: AiBinding;
  /** Its model, e.g. "@cf/google/gemma-4-26b-a4b-it". */
  WORKERS_AI_MODEL: string;
  /**
   * Gemini API keys, comma-separated: the second AI (gemini.ts), one key at a time in turn
   * (a secret: `wrangler secret put GEMINI_KEYS`). Without it, only Workers AI.
   */
  GEMINI_KEYS?: string;
  /** Its model, e.g. "gemini-3.1-flash-lite". */
  GEMINI_MODEL: string;
  /**
   * A Discord webhook for alerts and the daily summary (alerts.ts; a secret: `wrangler secret
   * put ALERT_WEBHOOK`). Without it, they only go to the log.
   */
  ALERT_WEBHOOK?: string;
  /** Salt for the daily listener fingerprint (a secret: `wrangler secret put IP_SALT`). */
  IP_SALT: string;
  /** Comma-separated language codes, e.g. "en,es", or "*" for every language the extension offers. */
  TARGETS: string;
  DAILY_OUTPUT_TOKENS: string;
  DAILY_SONGS_PER_VISITOR: string;
  /** Characters of new songs one address may add per UTC day; unset or "0": no limit. */
  DAILY_CHARS_PER_VISITOR?: string;
  /** Songs translated at the same time. */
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
  };
}

/** The Gemini keys in GEMINI_KEYS, in order, blanks dropped. */
export const geminiKeys = (env: Pick<Env, 'GEMINI_KEYS'>): string[] =>
  (env.GEMINI_KEYS ?? '').split(/[\s,]+/).map((k) => k.trim()).filter(Boolean);
