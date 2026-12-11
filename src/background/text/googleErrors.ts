/** Google asked us to slow down (429, or a redirect to its "unusual traffic" CAPTCHA page). */
export class RateLimited extends Error {}

/**
 * How long a request to Google is waited for: it answers in about a second, and a song's
 * romanization is shown with its translation, so a network where Google never answers (a
 * firewall, a captive portal) held back romanizations made on this device for as long as the
 * connection took to give up (2026-12-11). The other services are given 10 s too.
 */
export const GOOGLE_TIMEOUT_MS = 10_000;

/** A request's signal that gives up after GOOGLE_TIMEOUT_MS (none where the browser has no AbortSignal.timeout). */
export const googleDeadline = (): { signal?: AbortSignal } =>
  typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) } : {};

/** The request gave up waiting (googleDeadline). */
export const timedOut = (e: unknown): boolean => (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
