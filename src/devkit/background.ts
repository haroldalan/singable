// The dev kit's background side: extension-wide ops and a log of the requests the
// background served. See protocol.ts.
import type { DevAnswer, DevBackgroundReq } from './protocol';
import { cacheClear, cacheDelete, cacheGet, cacheSet } from '../background/cache';
import { lyricsKey } from '../background/lyrics/find';
import type { TrackMeta } from '../shared/types';
import { expectedScript, scriptShare } from '../shared/scripts';
import { ytm } from '../background/lyrics/ytm';
import { unison } from '../background/lyrics/unison';
import { lrclibCandidates } from '../background/lyrics/lrclib';
import { parseLrc, plainLines } from '../background/lyrics/lrc';
import { processLines } from '../background/text/process';
import { resetSettings } from '../shared/settings';
import { pressed } from '../background/toolbar';
import { aiTranslate } from '../background/text/ai';
import { hash } from '../shared/hash';
import { unswap } from '../shared/align';
import { benchSong, type BenchSpotify, type NeteaseCandidate } from './bench';

const LOG_MAX = 300;
const trail: string[] = [];

/** Records one request the background served (dev kit builds only). */
export function devLog(line: string): void {
  trail.push(`${new Date().toISOString().slice(11, 23)} ${line}`);
  if (trail.length > LOG_MAX) trail.shift();
}

/** The last n lines of the request log. */
export function devTrail(n = 50): string[] {
  return trail.slice(-n);
}

/** Wraps the background's handlers so each request is logged with its time and outcome. */
export function logged<H extends Record<string, (p: never, s: never) => unknown>>(handlers: H): H {
  const out = {} as Record<string, (p: never, s: never) => unknown>;
  for (const [name, fn] of Object.entries(handlers)) {
    out[name] = async (p: never, s: never) => {
      const t = performance.now();
      try {
        const v = await fn(p, s);
        devLog(`${name} ${Math.round(performance.now() - t)} ms ${summary(v)}${about(p)}`);
        return v;
      } catch (e) {
        devLog(`${name} ${Math.round(performance.now() - t)} ms error: ${String((e as Error)?.message || e)}${about(p)}`);
        throw e;
      }
    };
  }
  return out as H;
}

function about(p: unknown): string {
  const meta = (p as { meta?: { id?: string; name?: string } })?.meta ?? (p as { id?: string; name?: string });
  return meta?.id && meta?.name ? ` [${meta.name} ${meta.id}]` : '';
}

function summary(v: unknown): string {
  if (v === null || v === undefined) return '-> none';
  if (typeof v !== 'object') return `-> ${String(v)}`;
  const o = v as { lines?: unknown[]; source?: string; aligned?: boolean };
  if (Array.isArray(o.lines)) return `-> ${o.lines.length} lines${o.source ? ` from ${o.source}` : ''}${o.aligned === undefined ? '' : o.aligned ? ' aligned' : ' own timing'}`;
  return '-> ok';
}

async function cacheKeys(filter?: string): Promise<string[]> {
  const index = ((await chrome.storage.local.get('cache-index'))['cache-index'] ?? {}) as Record<string, number>;
  return Object.keys(index)
    .filter((k) => !filter || k.includes(filter))
    .sort((a, b) => index[b] - index[a]);
}

type Op = (args: Record<string, unknown> | undefined, sender?: chrome.runtime.MessageSender) => unknown;

const OPS: Record<string, Op> = {
  /**
   * Puts another tab in front of the asking one (Spotify's), as a click on that tab would, opening
   * one if the window has no other; tabBack brings the asking tab back. A real tab switch in both
   * browsers (the Firefox driver can't switch tabs itself).
   */
  async tabAway(args, sender) {
    const me = sender?.tab;
    if (me?.id === undefined) throw new Error('tabAway: ask from a tab');
    const others = (await chrome.tabs.query({ windowId: me.windowId })).filter((t) => t.id !== me.id);
    const t = others[0] ?? (await chrome.tabs.create({ windowId: me.windowId, url: String(args?.url ?? 'https://example.com/'), active: false }));
    await chrome.tabs.update(t.id!, { active: true });
    return { inFront: t.id, hidden: me.id };
  },
  async tabBack(_args, sender) {
    const id = sender?.tab?.id;
    if (id === undefined) throw new Error('tabBack: ask from a tab');
    await chrome.tabs.update(id, { active: true });
    return { inFront: id };
  },
  async forget(args) {
    const id = String(args?.id ?? '');
    if (!id) throw new Error('forget: which track id?');
    const keys = await cacheKeys(id);
    for (const k of keys) await cacheDelete(k);
    // Also off the "no lyrics anywhere" list, or pages keep not claiming lyrics for it.
    let listed = false;
    for (const list of ['no-lyrics-ids', 'instrumental-ids']) {
      const ids = (await cacheGet<Record<string, number>>(list)) ?? {};
      if (!(id in ids)) continue;
      listed = true;
      delete ids[id];
      await cacheSet(list, ids, 3 * 24 * 3600_000);
    }
    devLog(`dev forget ${id}: ${keys.length} entries${listed ? ', off the no-lyrics list' : ''}`);
    return { id, removed: keys, noLyricsList: listed };
  },
  async clearCache() {
    await cacheClear();
    devLog('dev clearCache');
    return true;
  },
  async resetData() {
    await Promise.all([resetSettings(), cacheClear()]);
    devLog('dev resetData');
    return true;
  },
  /** A song's lines through romanization and translation, as the page would ask (uncached). */
  async process(args) {
    const a = (args ?? {}) as { lines?: string[]; language?: string | null; translateTo?: string };
    if (!Array.isArray(a.lines) || !a.lines.length) throw new Error('process: lines?');
    const lines = a.lines.map((l) => `${l}`);
    // Uncached: a marker no song has keeps the cache keys apart.
    const marker = `\u2063${Date.now()}`;
    const r = await processLines({ lines: [...lines, marker], language: a.language ?? null, romanize: true, translateTo: a.translateTo ?? 'en' });
    return { ...r, romanized: r.romanized?.slice(0, -1) ?? null, translated: r.translated?.slice(0, -1) ?? null };
  },
  /**
   * Google's translation and the AI's of the same lines into `target`, in full, to compare
   * them: the AI's as the server sent it and as it is shown (neighbouring lines it swapped put
   * back against Google's). A song the server has queued is asked about again every few
   * seconds, for up to `waitMs` (default two minutes).
   */
  async both(args) {
    const a = (args ?? {}) as { lines?: unknown[]; language?: string | null; target?: string; waitMs?: number };
    if (!Array.isArray(a.lines) || !a.lines.length || !a.target) throw new Error('both: lines and target?');
    const lines = a.lines.map((l) => `${l}`);
    const req = { lines, language: a.language ?? null, target: a.target };
    const t0 = Date.now();
    const google = processLines({ lines, language: req.language, romanize: false, translateTo: req.target })
      .then((p) => ({ ms: Date.now() - t0, translated: p.translated, error: p.translateError ?? null }), (e) => ({ ms: Date.now() - t0, translated: null, error: String(e?.message || e) }));
    const ai = (async () => {
      const until = t0 + (Number(a.waitMs) || 120_000);
      for (;;) {
        const r = await aiTranslate(req);
        if ('translated' in r) return { ms: Date.now() - t0, translated: r.translated, gaps: r.gaps ?? 0, why: null as string | null };
        if (r.unavailable !== 'queued' || Date.now() > until) return { ms: Date.now() - t0, translated: null, gaps: null, why: `${r.unavailable}${r.detail ? `: ${r.detail}` : ''}` };
        // Queued on the server: this device would wait ten minutes before asking again.
        await cacheDelete(`sent:ai2:${req.target}:${hash(lines.join('\n'))}`);
        await new Promise((res) => setTimeout(res, 5000));
      }
    })();
    const [g, x] = await Promise.all([google, ai]);
    const shown = x.translated ? unswap(x.translated, g.translated ?? undefined, lines) : null;
    return {
      target: req.target, language: req.language, lines,
      google: g, ai: x, shown,
      swapsPutBack: shown && x.translated ? shown.filter((t, i) => t !== x.translated![i]).length : 0,
    };
  },
  /** What each source has for a song (no cache): synced, lines, share of lines in the song's script. */
  async sources(args) {
    const meta = args?.meta as TrackMeta | undefined;
    if (!meta?.id) throw new Error('sources: no song');
    const script = expectedScript(meta.languages);
    const describe = (lines: { text: string }[], synced: boolean, source: string, duration?: number) => {
      const worded = lines.map((l) => l.text).filter((t) => /\p{L}/u.test(t));
      const inScript = script ? worded.filter((t) => scriptShare(t, script) >= 0.5).length / Math.max(1, worded.length) : null;
      return { source, synced, lines: worded.length, inScript: inScript == null ? null : Math.round(inScript * 100) / 100, ...(duration != null ? { duration } : {}) };
    };
    const [yt, lr, un] = await Promise.allSettled([ytm(meta), lrclibCandidates(meta, fetch, { deep: true }), unison(meta)]);
    return {
      script,
      durationS: Math.round(meta.durationMs / 1000),
      ytm: yt.status === 'fulfilled' ? (yt.value ? describe(yt.value.lines, yt.value.synced, yt.value.source) : null) : `failed: ${String((yt.reason as Error)?.message ?? yt.reason)}`,
      lrclib: lr.status === 'fulfilled'
        ? lr.value.map((r) => describe(r.syncedLyrics ? parseLrc(r.syncedLyrics) : plainLines(r.plainLyrics ?? ''), !!r.syncedLyrics, `LRCLIB ${r.id}`, r.duration))
        : `failed: ${String((lr.reason as Error)?.message ?? lr.reason)}`,
      unison: un.status === 'fulfilled'
        ? (un.value ? { ...describe(un.value.lines, un.value.synced, 'Unison'), exact: un.value.exact, wordTimed: !!un.value.words, language: un.value.language, credit: un.value.credit } : null)
        : `failed: ${String((un.reason as Error)?.message ?? un.reason)}`,
    };
  },
  /** The lyrics benchmark for one song (bench.ts): numbers only, nothing cached. */
  async bench(args) {
    const meta = args?.meta as TrackMeta | undefined;
    if (!meta?.id) throw new Error('bench: no song');
    return benchSong({ meta, spotify: (args?.spotify as BenchSpotify | null) ?? null, netease: (args?.netease as NeteaseCandidate[] | undefined) ?? [] });
  },
  /** Puts a song into the "no lyrics anywhere" state, as a finished lookup that found nothing. */
  async seedNone(args) {
    const meta = args?.meta as TrackMeta | undefined;
    if (!meta?.id) throw new Error('seedNone: no song');
    const at = Date.now();
    await cacheSet(lyricsKey(meta), { found: null, at, complete: true }, 90 * 24 * 3600_000);
    const ids = ((await cacheGet<Record<string, number>>('no-lyrics-ids')) ?? {});
    ids[meta.id] = at;
    await cacheSet('no-lyrics-ids', ids, 3 * 24 * 3600_000);
    devLog(`dev seedNone ${meta.id}`);
    return { id: meta.id, seeded: true };
  },
  /** Forgets every cached result whose key contains `filter` (a song's line hash, a track id). */
  async uncache(args) {
    const filter = String(args?.filter ?? '');
    if (filter.length < 4) throw new Error('uncache: a filter of at least 4 characters');
    // From storage itself, not the index: the index is saved two seconds behind, and an entry
    // written a moment ago isn't listed yet.
    const keys = Object.keys(await chrome.storage.local.get(null)).filter((k) => k.includes(filter));
    for (const k of keys) await cacheDelete(k);
    return keys;
  },
  cacheKeys: (args) => cacheKeys(args?.filter as string | undefined),
  cacheGet: async (args) => (await chrome.storage.local.get(String(args?.key)))[String(args?.key)] ?? (await cacheGet(String(args?.key))) ?? null,
  log: (args) => devTrail(Number(args?.n) || 50),
  /**
   * Presses the toolbar button as a click would: on the active tab of the window in front (or
   * on `tabId`), with that window focused and any open popup closed first, as under a real
   * click. Says what the press did, which tab is in front afterwards, and what the popup
   * shows. `delay` (ms): press later and answer at once, for a press with no Spotify tab open
   * (close it meanwhile); `toolbarResult` then has what it did.
   */
  async toolbarClick(args) {
    const delay = Number(args?.delay) || 0;
    if (!delay) return (lastPress = await pressToolbar(args));
    lastPress = null;
    setTimeout(() => void pressToolbar(args).then((r) => { lastPress = r; }, (e) => { lastPress = { error: String(e?.message || e) }; }), delay);
    return { pressingIn: delay };
  },
  toolbarResult: () => lastPress,
  /**
   * Makes the background's requests to some services fail, as if they were unreachable:
   * every request whose address contains one of `match` (e.g. ['googleapis.com'] for Google
   * Translate and its backup). With `delayMs` they are answered that much later instead (a slow
   * service: ['music.youtube', 'lrclib'] with 4000 makes the original script arrive late).
   * No argument, or an empty list: all requests go through again. Lasts until then, or until
   * the background restarts.
   */
  breakNetwork(args) {
    const match = Array.isArray(args?.match) ? (args!.match as unknown[]).map((m) => `${m}`).filter(Boolean) : [];
    const delayMs = Math.max(0, Number(args?.delayMs) || 0);
    const g = globalThis as { fetch: typeof fetch; __skRealFetch?: typeof fetch };
    g.__skRealFetch ??= g.fetch.bind(globalThis);
    const real = g.__skRealFetch;
    g.fetch = match.length
      ? (input, init) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          if (!match.some((m) => url.includes(m))) return real(input, init);
          if (!delayMs) return Promise.reject(new TypeError('Failed to fetch (dev kit: breakNetwork)'));
          // A slow network still lets a request give up (its signal), as a real one does.
          return new Promise<Response>((resolve, reject) => {
            const signal = init?.signal;
            if (signal?.aborted) return reject(signal.reason);
            const timer = setTimeout(() => resolve(real(input, init)), delayMs);
            signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
          });
        }
      : real;
    devLog(`dev breakNetwork ${match.join(', ') || 'off'}${delayMs ? ` +${delayMs} ms` : ''}`);
    return delayMs ? { slowed: match, delayMs } : { failing: match };
  },
  /** What the popup shows now (as opened from the toolbar), or null when it isn't open. */
  popupText: () => askPopup('text'),
  popupSize: (args) => askPopup('size', Array.isArray(args?.texts) ? (args.texts as string[]) : undefined),
  closePopup: async () => (await askPopup('close')) !== null,
  reloadExtension() {
    devLog('dev reloadExtension');
    // Answer first: the reload ends this service worker.
    setTimeout(() => chrome.runtime.reload(), 100);
    return { reloading: true, version: chrome.runtime.getManifest().version };
  },
};

/** Asks the open popup (entrypoints/popup, dev builds) for its text, or to close; null when none is open. */
const askPopup = (what: 'text' | 'close' | 'size', texts?: string[]): Promise<string | null> =>
  (chrome.runtime.sendMessage({ skDevPopup: what, ...(texts ? { texts } : {}) }) as Promise<string | undefined>).then((r) => r ?? null, () => null);

let lastPress: unknown = null;

async function pressToolbar(args: Record<string, unknown> | undefined) {
  const tabId = Number(args?.tabId);
  await askPopup('close');
  const [on] = Number.isInteger(tabId) && tabId > 0 ? [await chrome.tabs.get(tabId)] : await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!on) throw new Error('toolbarClick: no tab to press it on');
  if (on.windowId !== undefined) await chrome.windows.update(on.windowId, { focused: true }).catch(() => {});
  const did = await pressed(on);
  const shown: { ms: number; text: string | null }[] = [];
  // What the popup shows as it settles (a tab just opened says "Opening Spotify…" first).
  for (const ms of [300, 1500, 4000]) {
    await new Promise((r) => setTimeout(r, ms - (shown.at(-1)?.ms ?? 0)));
    shown.push({ ms, text: await askPopup('text') });
    if (did.how !== 'opened') break;
  }
  const [front] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  devLog(`dev toolbarClick on ${on.id} -> ${did.how}, popup: ${did.popup}`);
  return {
    pressedOn: { tab: on.id, spotify: !!on.url?.startsWith('https://open.spotify.com/') },
    did,
    inFront: { tab: front?.id, url: front?.url ?? '(another site)' },
    popupOpen: shown.at(-1)!.text !== null,
    popup: shown,
  };
}

/** Serves the dev kit's background ops; other ops (health, storage) go through `extra`. */
export function serveDevkitBackground(extra: Record<string, Op>): void {
  const ops = { ...OPS, ...extra };
  chrome.runtime.onMessage.addListener((msg: unknown, sender, reply: (r: DevAnswer) => void) => {
    const req = msg as DevBackgroundReq | undefined;
    if (!req?.skDev || typeof req.op !== 'string') return false;
    const fn = Object.hasOwn(ops, req.op) ? ops[req.op] : null;
    if (!fn) {
      reply({ ok: false, error: `unknown op ${req.op} (try __skDev.help())` });
      return false;
    }
    Promise.resolve()
      .then(() => fn(req.args as Record<string, unknown> | undefined, sender))
      .then((value) => reply({ ok: true, value }), (e) => reply({ ok: false, error: String(e?.message || e) }));
    return true;
  });
}
