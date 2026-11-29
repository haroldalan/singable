// The one Durable Object that owns the backlog: every new song comes here, so it knows exactly
// how many songs are being translated, and its alarm is the worker.
import { DurableObject } from 'cloudflare:workers';
import { Backlog, type Submitted } from './backlog';
import type { Request } from './core';
import { d1Sink } from './d1';
import { deepseek } from './deepseek';
import { configFrom, type Env } from './env';
import { sqlStore } from './sqlstore';
import { analytics } from './stats';

export class Translator extends DurableObject<Env> {
  private backlog: Backlog;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const record = analytics(env.STATS);
    this.backlog = new Backlog(
      sqlStore(ctx.storage.sql),
      // Translations and the day's AI usage to D1; events to Analytics Engine (stats.ts).
      { ...d1Sink(env.DB), event: async (_day, what, song) => record({ kind: 'backlog', what, ...song }) },
      deepseek({ apiBase: env.API_BASE, apiKey: env.API_KEY, model: env.MODEL }),
      configFrom(env),
      (at) => { void this.wakeAt(at); },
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

  async alarm(): Promise<void> {
    await this.backlog.drain();
  }
}
