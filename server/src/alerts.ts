// Telling the owner, on Discord: a webhook in THA Studio's private #moderator-only channel
// (the ALERT_WEBHOOK secret). Free, and seen on a phone within the minute.
//
// - AI translations stopped, and back (backlog.ts), and an AI key refused (providers.ts): each
//   kind at most once every REPEAT_MS, so a flapping AI can't flood the channel.
// - Every day at 00:15 UTC, a summary of the day before (dailySummary): it also says the server
//   is alive. A morning without one is itself the alert (a broken Worker can't send anything).
//
// Without ALERT_WEBHOOK, messages only go to the log.
import { duration, utcTime, type Health, type JobStore, type Notify, type Usage } from './backlog';
import type { RestWhy } from './core';

/** Each kind of alert at most once in this long. */
export const REPEAT_MS = 6 * 3_600_000;

export interface AlertOptions {
  webhook?: string;
  store: Pick<JobStore, 'meta' | 'setMeta'>;
  fetch?: typeof fetch;
  clock?: () => number;
  /** Keeps the request alive after the caller returns (the Durable Object's ctx.waitUntil). */
  waitUntil?: (p: Promise<unknown>) => void;
}

export function alerter(o: AlertOptions): Notify {
  const clock = o.clock ?? Date.now;
  const doFetch = o.fetch ?? fetch;
  return (kind, text) => {
    const now = clock();
    const last = Number(o.store.meta(`alert:${kind}`) ?? 0);
    // The daily summary goes out once a day; the rest at most once every REPEAT_MS.
    const gap = kind === 'summary' ? 20 * 3_600_000 : REPEAT_MS;
    if (now - last < gap) return;
    o.store.setMeta(`alert:${kind}`, String(now));
    console.log(`alert (${kind}): ${text}`);
    if (!o.webhook) return;
    const sent = doFetch(o.webhook, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Pings no one, whatever the text holds.
      body: JSON.stringify({ username: 'Singable server', content: text.slice(0, 1900), allowed_mentions: { parse: [] } }),
    })
      .then((res) => { if (!res.ok) console.error(`alert: Discord answered ${res.status}`); })
      .catch((e) => { console.error(`alert: ${String((e as Error)?.message || e)}`); });
    o.waitUntil?.(sent);
  };
}

/** What an AI being refused looks like to the owner. */
export function keyRefusedText(name: string, until: number): string {
  return `${name} was refused (a key revoked or wrong). It rests until ${utcTime(until)} and the other AIs carry on. If it was a Gemini key, replace it: \`npx wrangler secret put GEMINI_KEYS\`, key ${name.replace(/\D/g, '') || '?'} in the list.`;
}

export interface SummaryInput {
  day: string;
  counts: Record<string, number>;
  usage: Usage;
  waiting: number;
  health: Health;
  resting: { name: string; until: number; why: RestWhy }[];
  now: number;
}

/** Workers AI's neurons from tokens (Gemma 4 26B, pricing of 2026-11-18): 10,000 a day are free. */
const neurons = (input: number, output: number) => Math.round((input * 9091 + output * 27273) / 1e6);

/** The day before, in a few lines. */
export function dailySummary(s: SummaryInput): string {
  const c = (name: string) => s.counts[name] ?? 0;
  const models = Object.keys(s.counts).filter((k) => k.startsWith('translated:')).map((k) => k.slice('translated:'.length));
  const short = (m: string) => (m.startsWith('@cf/') ? 'Gemma' : m.startsWith('gemini') ? 'Gemini' : m);
  const byModel = models.map((m) => `${short(m)} ${c(`translated:${m}`)}`).join(', ');
  const gemma = models.filter((m) => m.startsWith('@cf/')).reduce((n, m) => n + neurons(c(`input:${m}`), c(`output:${m}`)), 0);
  const lines = [
    `**Singable server, ${s.day}** (UTC)`,
    `New songs ${c('queued')}, translated ${c('translated')}${byModel ? ` (${byModel})` : ''}, given up ${c('gave-up')}, dropped ${c('dropped')}.`,
    `Gemma used about ${gemma.toLocaleString('en-US')} of its 10,000 free neurons. AI tokens: ${s.usage.input.toLocaleString('en-US')} in, ${s.usage.output.toLocaleString('en-US')} out.`,
    `Waiting now: ${s.waiting}.`,
  ];
  if (s.health.down !== null) lines.push(`**AI translations are down**, since ${utcTime(s.health.down)} (${duration(s.now - s.health.down)}). Last error: ${s.health.lastError.slice(0, 300)}`);
  if (c('ai-down')) lines.push(`AI translations stopped ${c('ai-down')} time${c('ai-down') === 1 ? '' : 's'} during the day.`);
  const resting = s.resting.filter((r) => r.why !== 'minute');
  if (resting.length) lines.push(`Resting: ${resting.map((r) => `${r.name} (${r.why}, until ${utcTime(r.until)})`).join(', ')}.`);
  return lines.join('\n');
}
