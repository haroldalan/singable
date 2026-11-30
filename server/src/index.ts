// Singable's translation server: a Cloudflare Worker (http.ts) and the Durable Object
// that keeps the backlog (translator.ts).
import { utcDay } from './core';
import { cleanUp } from './d1';
import type { Env } from './env';
import { handle } from './http';

export { Translator } from './translator';

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => handle(request, env, {}, (p) => ctx.waitUntil(p)),
  // Daily: yesterday's summary to Discord (alerts.ts); the backlog forgets yesterday's listeners
  // and songs nobody asked for in 30 days; the database drops stats older than 90 days.
  async scheduled(_event: ScheduledController, env: Env) {
    const backlog = env.TRANSLATOR.get(env.TRANSLATOR.idFromName('backlog'), { locationHint: 'apac' });
    try {
      await backlog.summary();
    } catch (e) {
      console.error(`summary: ${String((e as Error)?.message || e)}`);
    }
    await backlog.cleanUp();
    await cleanUp(env.DB, utcDay(Date.now() - 90 * 86_400_000));
  },
} satisfies ExportedHandler<Env>;
