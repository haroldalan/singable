// The second AI: Gemini 3.1 Flash-Lite on Google's Gemini API (AI Studio keys), for the songs
// Workers AI can't take: its day's allowance spent, busy, or its answer unusable (providers.ts).
// The most consistent of the Gemini models in the 2026-11-30 blind test, and the cheapest
// (docs/ai-provider-plan.md). One key per client; providers.ts takes the keys in turn.
//
// Google's free tier keeps what it is sent and may train on it (PRIVACY_POLICY.md says so).
import { UpstreamError, type AiAnswer, type Translate } from './core';
import { readTranslations, systemPrompt, userMessage } from './prompt';

export interface GeminiOptions {
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  clock?: () => number;
}

const API = 'https://generativelanguage.googleapis.com/v1beta/models';

/** The next midnight in Los Angeles (ms), when Google's free daily quotas start over. */
export function nextPacificMidnight(now: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(now))
      .map((p) => [p.type, Number(p.value)]),
  ) as { hour: number; minute: number; second: number };
  const sinceMidnight = ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000 + (now % 1000);
  // On the two days a year the clocks change this is an hour off; a key still spent then just
  // rests again.
  return now - sinceMidnight + 86_400_000;
}

/**
 * Google's answer to a failed request, sorted:
 * - 429 on a per-day quota: the key rests until midnight Pacific.
 * - 429 otherwise: a per-minute limit, so the key rests a minute.
 * - 401, 403, or a 400 saying the key is invalid or expired: the key is refused, and rests a day.
 * - 5xx: busy.
 * - Anything else: failed.
 */
export function geminiError(status: number, body: string, now: number): UpstreamError {
  const message = `gemini HTTP ${status}: ${(body.match(/"message":\s*"([^"]{0,200})/)?.[1] ?? body.slice(0, 200))}`;
  if (status === 429) {
    return /PerDay/i.test(body)
      ? new UpstreamError(message, false, { why: 'quota', until: nextPacificMidnight(now) })
      : new UpstreamError(message, true, { why: 'minute', until: now + 60_000 });
  }
  if (status === 401 || status === 403 || (status === 400 && /API.?key|expired|revoked/i.test(body))) {
    return new UpstreamError(message, false, { why: 'key-refused', until: now + 86_400_000 });
  }
  return new UpstreamError(message, status >= 500);
}

export function gemini(o: GeminiOptions): Translate {
  const doFetch = o.fetch ?? fetch;
  const clock = o.clock ?? Date.now;
  return async ({ language, target, lines }): Promise<AiAnswer> => {
    let res: Response;
    try {
      res = await doFetch(`${API}/${o.model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': o.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt(target) }] },
          contents: [{ role: 'user', parts: [{ text: userMessage(language, lines) }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 8000,
            responseMimeType: 'application/json',
            // As little thinking as the model allows: it thought 0 tokens on every test song.
            thinkingConfig: { thinkingLevel: 'minimal' },
          },
        }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 60_000),
      });
    } catch (e) {
      throw new UpstreamError(`gemini unreachable: ${String((e as Error)?.message || e)}`, true);
    }
    if (!res.ok) throw geminiError(res.status, await res.text().catch(() => ''), clock());
    const j = (await res.json().catch(() => null)) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
    } | null;
    const text = (j?.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
    const u = j?.usageMetadata ?? {};
    return {
      translations: readTranslations(text),
      input: u.promptTokenCount ?? 0,
      // Thinking is billed as output.
      output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
      model: o.model,
    };
  };
}
