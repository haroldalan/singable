// The first AI: Gemma 4 26B on Cloudflare Workers AI, through the Worker's `AI` binding. Free up
// to 10,000 neurons a day (a song takes about 20: about 500 songs a day), no key, nothing kept.
// Chosen 2026-11-30 in a blind test of 15 real songs (docs/ai-provider-plan.md): level with
// Gemini 3.1 Flash-Lite, which takes over when this one's day is spent (providers.ts).
import { tomorrow, UpstreamError, type AiAnswer, type Translate } from './core';
import { readTranslations, systemPrompt, userMessage } from './prompt';

/** What this file uses of the `AI` binding (the real one is `Ai` in @cloudflare/workers-types). */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface WorkersAiOptions {
  ai: AiBinding;
  model: string;
  timeoutMs?: number;
  clock?: () => number;
}

/**
 * An error from Workers AI, sorted: the day's free neurons spent (rest until 00:00 UTC, when
 * they come back), busy (capacity, rate limits, timeouts, the service down), or anything else.
 * Workers AI's errors carry a code and a message ("4006: you have used up your daily free
 * allocation of 10,000 neurons ...", "3040: Capacity temporarily exceeded ...").
 */
export function workersAiError(message: string, now: number): UpstreamError {
  if (/\b4006\b|daily free allocation|neurons/i.test(message)) {
    return new UpstreamError(`workers ai: ${message}`, false, { why: 'quota', until: tomorrow(now) });
  }
  const busy = /\b(3040|3036|3007|3008|429|5\d\d)\b|capacity|rate.?limit|timed? ?out|overloaded|unavailable|try again/i.test(message);
  return new UpstreamError(`workers ai: ${message}`, busy);
}

export function workersAi(o: WorkersAiOptions): Translate {
  const clock = o.clock ?? Date.now;
  return async ({ language, target, lines }): Promise<AiAnswer> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let out: unknown;
    try {
      out = await Promise.race([
        o.ai.run(o.model, {
          messages: [
            { role: 'system', content: systemPrompt(target) },
            { role: 'user', content: userMessage(language, lines) },
          ],
          temperature: 0.3,
          max_tokens: 8000,
          response_format: { type: 'json_object' },
          // Thinking off: Gemma thinks by default, which took twice the time and tokens for the
          // same translations (2026-11-30).
          chat_template_kwargs: { enable_thinking: false },
        }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), o.timeoutMs ?? 90_000); }),
      ]);
    } catch (e) {
      throw workersAiError(String((e as Error)?.message || e), clock());
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    const j = out as {
      choices?: { message?: { content?: string } }[];
      response?: string;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    } | null;
    const content = j?.choices?.[0]?.message?.content ?? j?.response ?? '';
    return {
      translations: readTranslations(content),
      input: j?.usage?.prompt_tokens ?? 0,
      output: j?.usage?.completion_tokens ?? 0,
      model: o.model,
    };
  };
}
