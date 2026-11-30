// The one Durable Object that owns the backlog: every new song comes here, so it knows exactly
// how many songs are being translated, and its alarm is the worker.
import { DurableObject } from 'cloudflare:workers';
import { alerter, dailySummary, keyRefusedText } from './alerts';
import { Backlog, type Submitted } from './backlog';
import { utcDay, type Request } from './core';
import { d1Sink } from './d1';
import { configFrom, geminiKeys, type Env } from './env';
import { gemini } from './gemini';
import { inOrder, type Provider } from './providers';
import { restStore, sqlStore } from './sqlstore';
import { analytics } from './stats';
import { workersAi } from './workersai';

export class Translator extends DurableObject<Env> {
  private backlog: Backlog;
  private store: ReturnType<typeof sqlStore>;
  private rests: ReturnType<typeof restStore>;
  private notify: ReturnType<typeof alerter>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const record = analytics(env.STATS);
    const store = (this.store = sqlStore(ctx.storage.sql));
    this.rests = restStore(ctx.storage.sql);
    // Alerts to Discord (alerts.ts): AI translations stopped or back, a key refused, the daily summary.
    const notify = (this.notify = alerter({ webhook: env.ALERT_WEBHOOK, store, waitUntil: (p) => ctx.waitUntil(p) }));
    // Workers AI first, then the Gemini keys in turn (providers.ts).
    const first: Provider[] = env.AI ? [{ name: 'workers-ai', translate: workersAi({ ai: env.AI, model: env.WORKERS_AI_MODEL }) }] : [];
    const second: Provider[] = geminiKeys(env).map((apiKey, i) => ({ name: `gemini-${i + 1}`, translate: gemini({ apiKey, model: env.GEMINI_MODEL }) }));
    const ai = inOrder([first, second], this.rests, {
      onRest: (name, why, until) => {
        record({ kind: 'provider', what: why, model: name });
        // One kind for every key, so ten keys revoked at once send one message (the daily
        // summary lists every AI resting).
        if (why === 'key-refused') notify('key-refused', keyRefusedText(name, until));
      },
    });
    this.backlog = new Backlog(
      store,
      // Translations and the day's AI usage to D1; events to Analytics Engine (stats.ts).
      { ...d1Sink(env.DB), event: async (_day, what, song) => record({ kind: 'backlog', what, ...song }) },
      ai,
      configFrom(env),
      (at) => { void this.wakeAt(at); },
      Date.now,
      undefined,
      undefined,
      notify,
    );
  }

  /** The alarm at `at`, unless one is set sooner. */
  private async wakeAt(at: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  submit(req: Request & { key: string; who: string }): Promise<Submitted> {
    return this.backlog.submit(req);
  }

  status() {
    return this.backlog.status();
  }

  cleanUp(): number {
    return this.backlog.cleanUp();
  }

  /** Yesterday (UTC) in a few lines, to Discord (the daily cron, just after midnight UTC). */
  summary(): string {
    const now = Date.now();
    const day = utcDay(now - 86_400_000);
    const text = dailySummary({
      day, counts: this.store.counts(day), usage: this.store.usage(day), waiting: this.backlog.status().waiting,
      health: this.backlog.health(), resting: this.rests.resting(now), now,
    });
    this.notify('summary', text);
    return text;
  }

  async alarm(): Promise<void> {
    await this.backlog.drain();
  }
}
