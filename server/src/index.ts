// Spotify Karaoke's translation server: a Cloudflare Worker (http.ts) and the Durable Object
// that keeps the backlog (translator.ts).
import { utcDay } from './core';
import { cleanUp } from './d1';
import type { Env } from './env';
import { handle } from './http';

export { Translator } from './translator';

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => handle(request, env, {}, (p) => ctx.waitUntil(p)),
  // Daily: the backlog forgets yesterday's listeners and songs nobody asked for in 30 days;
  // the database drops stats older than 90 days.
  async scheduled(_event: ScheduledController, env: Env) {
    await env.TRANSLATOR.get(env.TRANSLATOR.idFromName('backlog'), { locationHint: 'apac' }).cleanUp();
    await cleanUp(env.DB, utcDay(Date.now() - 90 * 86_400_000));
  },
} satisfies ExportedHandler<Env>;
