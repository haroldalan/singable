// Where AI translations come from (server/ in this repository), for the background and the popup.

/** The translation server, deployed 2026-11-11. A build can point elsewhere with WXT_AI_SERVER (`off` for none). */
const DEPLOYED = 'https://spotify-karaoke-translate.uno-worker.workers.dev';
const chosen = (import.meta.env.WXT_AI_SERVER as string | undefined) || DEPLOYED;
export const AI_SERVER: string = chosen === 'off' ? '' : chosen.replace(/\/$/, '');

/** Target languages the server translates into (its TARGETS). */
export const AI_TARGETS = ['en'];
