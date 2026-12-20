// Runs in Spotify's own JavaScript world from document_start. Wraps window.fetch to:
//  - report track metadata, and claim lyrics for songs Spotify has none for;
//  - report every set of lyrics Spotify loads (current song and the prefetched next one);
//  - answer Spotify's 404 for a song without lyrics with lyrics we found elsewhere;
//  - upgrade unsynced lyrics, and restore the original script of romanized lyrics.
// It never touches the DOM.
import { DEVKIT } from '../devkit/protocol';
import { sungLanguage } from '../shared/sungLanguage';
import { pairByTime } from '../shared/pairByTime';
import { TAG, isDown, type Down, type PageConfig, type Up } from './channel';
import { buildColorLyrics, classify, harvestTracks, parseColorLyrics, parseMeta, type TrackHint } from './spotifyFormat';
import type { TimedWord, FoundLyrics, NativeResult, TrackMeta } from '../shared/types';
import { expectedScript, songScript } from '../shared/scripts';
import { isLikelyRomanizedFallback } from '../shared/romanizedDetector';
import { hasRomanizedPart, mostlyInScript } from '../shared/lineMix';
import { sameLyrics } from '../shared/sameLyrics';

/** A copy's line start times (synced copies only) and word times, for the word sweep. */
function timesOf(c: { lines: { startMs: number }[]; synced: boolean; words?: TimedWord[][] }): { times?: number[]; words?: TimedWord[][] } {
  return c.synced ? { times: c.lines.map((l) => l.startMs), ...(c.words ? { words: c.words } : {}) } : {};
}

export interface HookTiming {
  /** How long Spotify's lyrics request may wait for our lookup (Spotify shows its spinner). */
  lookupMs: number;
  /** How long Spotify's unsynced lyrics may wait for a synced copy. */
  upgradeMs: number;
  /** How long Spotify's romanized lyrics may wait for the original script. A later
   *  line-for-line copy is put on screen by the content script; another waits for the
   *  song's next load. */
  nativeMs: number;
  /** The same wait for a song that isn't playing yet (Spotify's prefetch of the next one):
   *  nobody is reading it, so the search may take its time. Once the song starts, at most
   *  nativeMs more. */
  nativeAheadMs: number;
  /** How long a lyrics response may wait for its track's metadata. */
  metaWaitMs: number;
  /** How long, once per page load, a response may wait for the extension's settings. */
  configWaitMs: number;
}

// Spotify's own lyrics wait at most 1.5 s for a synced copy, and 2.5 s for a copy in the
// song's own script (12 s for a song not playing yet). A native-script copy that comes later
// and matches line for line is put on screen by the content script; anything else later is
// used the next time the song loads (from cache).
//
// 2.5 s, not 1.5 s (2026-11-14): the lookup is three requests to YouTube Music one after
// another (search, next, browse). Measured on a dozen Hindi songs it took 0.9 to 2.0 s, so
// 1.5 s lost about one first play in three to the next load. The wait ends as soon as the
// copy arrives, and a song already looked up answers at once: the longer wait is only ever
// spent on a slow first lookup.
export const DEFAULT_TIMING: HookTiming = { lookupMs: 12_000, upgradeMs: 1_500, nativeMs: 2_500, nativeAheadMs: 12_000, metaWaitMs: 1_500, configWaitMs: 800 };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Whether the player bar shows this song: its title and, when the bar names artists, one of
 * the song's (two songs of one name, one playing and one fetched ahead, are told apart).
 * Unknown (no player bar yet, at page load) counts as playing: the short wait is the safe one.
 */
export function playingNow(doc: Document | undefined, meta: TrackMeta): boolean {
  if (!doc) return true;
  const bar = doc.querySelector('[data-testid="now-playing-widget"]') ?? doc.querySelector('[data-testid="now-playing-bar"]');
  const title = bar?.querySelector('[data-testid="context-item-link"]')?.textContent?.trim();
  if (!title) return true;
  if (title !== meta.name) return false;
  const artists = [...(bar?.querySelectorAll('a[href*="/artist/"]') ?? [])].map((a) => a.textContent?.trim() ?? '').filter(Boolean);
  return !artists.length || !meta.artists.length || meta.artists.some((a) => artists.includes(a));
}

/**
 * Whether a media element can be the song: Spotify plays the song through an element it never
 * puts in the page. Its Canvas, the short looping video behind the Now Playing view, is one in
 * the page, looping: taken for the song, it sent the clock back to 0 every 7 seconds and the word
 * sweep jumped about (found 2026-12-20, building the mini player).
 */
export function isSongMedia(m: HTMLMediaElement): boolean {
  return !m.loop && !m.isConnected;
}

export function installHook(win: Window & typeof globalThis = window, timing: HookTiming = DEFAULT_TIMING): void {
  if ((win as unknown as { __skHook?: boolean }).__skHook) return;
  (win as unknown as { __skHook?: boolean }).__skHook = true;

  let config: PageConfig = { spotifyOnly: [] };
  let spotifyOnly = new Set<string>();
  let ready = false;
  let configArrived!: () => void;
  const configReady = new Promise<void>((r) => (configArrived = r));
  /** Until the extension's settings (and its no-lyrics list) arrive, decisions wait briefly. */
  const settled = () => Promise.race([configReady, sleep(timing.configWaitMs)]);

  const outbox: Up[] = [];
  const metas = new Map<string, TrackMeta>();
  /** Track details from GraphQL responses: the fallback when metadata/4 never came. */
  const hints = new Map<string, TrackHint>();
  // Decision log for live diagnostics: window.__skLog (last 200 entries, no personal data).
  const trail: string[] = [];
  Object.defineProperty(win, '__skLog', { value: trail, enumerable: false });
  const note = (s: string) => { trail.push(`${Math.round(performance.now())} ${s}`); if (trail.length > 200) trail.shift(); };
  const replies = new Map<number, (v: unknown) => void>();

  // Spotify sometimes asks for a track's lyrics just before its metadata (the next track's
  // prefetch, 2026-11-09): wait for the metadata a little, then fall back to GraphQL details.
  const metaWaiters = new Map<string, ((m: TrackMeta) => void)[]>();
  const metaFor = (id: string): Promise<TrackMeta | undefined> => {
    const known = metas.get(id);
    if (known) return Promise.resolve(known);
    return new Promise((resolve) => {
      const done = (m?: TrackMeta) => { clearTimeout(timer); resolve(m); };
      const timer = setTimeout(() => {
        metaWaiters.set(id, (metaWaiters.get(id) ?? []).filter((w) => w !== done));
        const hint = hints.get(id);
        if (hint) note(`meta ${id} from graphql`);
        resolve(hint ? { ...hint, languages: [], hasLyrics: true } : undefined);
      }, timing.metaWaitMs);
      metaWaiters.set(id, [...(metaWaiters.get(id) ?? []), done]);
    });
  };
  let nextId = 1;

  const post = (msg: Up) => {
    if (ready || msg.kind === 'hello') win.postMessage(msg, win.location.origin);
    else outbox.push(msg);
  };
  /**
   * The last reports about songs. A copy of the content script that takes over in this page
   * (after an extension update) starts knowing nothing about the song playing or the one
   * already fetched: when it says it is ready, it is told again.
   */
  const recent: Up[] = [];
  const RECENT_MAX = 12;
  const emit = (type: string, data: unknown) => {
    const msg: Up = { tag: TAG, dir: 'up', kind: 'event', type, data };
    if (type !== 'error') {
      recent.push(msg);
      if (recent.length > RECENT_MAX) recent.shift();
    }
    post(msg);
  };
  /**
   * The song's exact place, for the word sweep. Spotify plays through a media element it never
   * puts in the page, so it is caught as it starts playing; its time goes to the content script
   * on play, pause, seek and rate changes, and on its own time updates (about four a second).
   * The page's other signs are coarse: the progress bar moves in one-second steps, and Spotify
   * marks a lyric line about half a second after it starts (measured 2026-11-28).
   */
  let media: HTMLMediaElement | null = null;
  /**
   * Not moving though not paused: just asked to play (data not there yet) or waiting for data.
   * The sweep would run ahead of the song, then jump back (seen on every resume, 2026-11-28).
   */
  let stalled = false;
  let lastTime = -1;
  const watched = new WeakSet<HTMLMediaElement>();
  const sendClock = () => {
    if (!ready || !media || !isSongMedia(media)) return;
    const data = { ms: Math.round(media.currentTime * 1000), playing: !media.paused && !media.ended && !stalled, rate: media.playbackRate || 1, at: Date.now() };
    win.postMessage({ tag: TAG, dir: 'up', kind: 'event', type: 'clock', data } satisfies Up, win.location.origin);
  };
  /**
   * Watches a media element: from when it is made (Spotify may start a song on one it never calls
   * play() on: seen 2026-11-29, the clock went quiet from a song started by a double click), and
   * when it is played. The clock follows whichever one is playing and moving.
   */
  const watchMedia = (m: HTMLMediaElement, played: boolean) => {
    if (played && isSongMedia(m)) {
      if (media !== m) stalled = false;
      media = m;
    }
    if (watched.has(m)) return;
    watched.add(m);
    // "seeking": the new place is known at once (Spotify redraws its lines before "seeked").
    for (const type of ['play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'timeupdate', 'ended', 'waiting']) {
      m.addEventListener(type, () => {
        // A Canvas (the song's looping video) plays alongside the song: never the song's time.
        if (!isSongMedia(m)) return;
        if (m !== media) {
          // Another element playing and moving: it is the song now.
          if ((type === 'playing' || type === 'timeupdate') && !m.paused && !m.ended) {
            media = m;
            stalled = false;
            lastTime = m.currentTime;
          } else return;
        }
        if (type === 'play' || type === 'waiting') stalled = true;
        else if (type === 'playing') stalled = false;
        // Moving again (some players say "playing" only once): its time has gone on.
        else if (type === 'timeupdate' && stalled && lastTime >= 0 && m.currentTime > lastTime) stalled = false;
        lastTime = m.currentTime;
        sendClock();
      });
    }
  };
  const Media = win.HTMLMediaElement as typeof HTMLMediaElement | undefined;
  if (Media) {
    const realPlay = Media.prototype.play;
    Media.prototype.play = function (this: HTMLMediaElement, ...args: Parameters<HTMLMediaElement['play']>) {
      try { watchMedia(this, true); } catch { /* never in the way of playing */ }
      return realPlay.apply(this, args);
    };
    const Doc = win.Document as typeof Document | undefined;
    if (Doc) {
      const realCreate = Doc.prototype.createElement;
      Doc.prototype.createElement = function (this: Document, ...args: Parameters<Document['createElement']>) {
        const el = realCreate.apply(this, args);
        try { if (el instanceof Media) watchMedia(el, false); } catch { /* never in the way */ }
        return el;
      } as Document['createElement'];
    }
  }

  const call = (type: string, data: unknown, timeoutMs: number) =>
    new Promise<unknown>((resolve) => {
      const id = nextId++;
      const timer = setTimeout(() => { replies.delete(id); resolve(null); }, timeoutMs);
      replies.set(id, (v) => { clearTimeout(timer); resolve(v); });
      post({ tag: TAG, dir: 'up', kind: 'call', id, type, data });
    });

  win.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== win || !isDown(e.data)) return;
    const msg = e.data as Down;
    if (msg.kind === 'ready' || msg.kind === 'config') {
      config = msg.data;
      spotifyOnly = new Set(config.spotifyOnly ?? []);
      configArrived();
      if (!ready) {
        ready = true;
        for (const m of outbox.splice(0)) win.postMessage(m, win.location.origin);
      } else if (msg.kind === 'ready') {
        for (const m of recent) win.postMessage(m, win.location.origin);
      }
      // Say so before any song has gone by: the popup tells a page nothing has happened on
      // (Spotify just opened, nothing played yet) from a page this script isn't in.
      if (msg.kind === 'ready') win.postMessage({ tag: TAG, dir: 'up', kind: 'event', type: 'alive', data: null } satisfies Up, win.location.origin);
      if (msg.kind === 'ready') sendClock();
    } else if (msg.kind === 'load-lyrics') {
      loadLyrics(msg.data?.id);
    } else if (msg.kind === 'reply') {
      replies.get(msg.id)?.(msg.data);
      replies.delete(msg.id);
    }
  });
  post({ tag: TAG, dir: 'up', kind: 'hello' });

  const json = (body: unknown, from: Response) => {
    const headers = new Headers(from.headers);
    headers.set('content-type', 'application/json');
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(JSON.stringify(body), { status: 200, statusText: 'OK', headers });
  };

  async function onMetadata(res: Response): Promise<Response | null> {
    if (!res.ok) return null;
    const raw = await res.clone().json();
    const meta = parseMeta(raw);
    if (!meta) return null;
    metas.set(meta.id, meta);
    if (metas.size > 300) metas.delete(metas.keys().next().value!);
    emit('meta', meta);
    for (const w of metaWaiters.get(meta.id) ?? []) w(meta);
    metaWaiters.delete(meta.id);
    note(`meta ${meta.id} has_lyrics=${meta.hasLyrics} lang=${meta.languages.join(',')}`);
    if (meta.hasLyrics) return null;
    await settled();
    // Every song without Spotify lyrics is claimed, instrumentals and songs nothing was found for
    // included: its lyrics view opens on our notice, so Search again and Add lyrics are always
    // there (an "instrumental" verdict can be wrong).
    if (spotifyOnly.has(meta.id)) return null;
    // Claim lyrics so Spotify enables its Lyrics button and asks color-lyrics for them.
    return json({ ...raw, has_lyrics: true }, res);
  }

  /**
   * The language whose script romanized lyrics stand in for, or null when they aren't romanized.
   * Judged by the lines: enough of them romanized (Latin letters, not English) is enough; a
   * multilingual song keeps its other lines in their own scripts and English.
   */
  function romanizedLanguage(lines: string[], meta: TrackMeta, tag: string | null): string | null {
    if (!hasRomanizedPart(lines)) return null;
    // No (or a Latin) language in the metadata: judge by the words and Spotify's lyrics tag.
    const verdict = isLikelyRomanizedFallback(lines, tag);
    const lang = meta.languages.find((l) => expectedScript([l])) ??
      (verdict.romanized && verdict.lang && expectedScript([verdict.lang]) ? verdict.lang : null);
    // Spotify already serves the song in its script: nothing to restore.
    return lang && !mostlyInScript(lines, expectedScript([lang])!) ? lang : null;
  }

  /**
   * Waits for a native-script copy: nativeMs for the song playing; for one not playing yet,
   * until it starts playing (then nativeMs more) or nativeAheadMs pass.
   */
  function nativeWithin(search: Promise<unknown>, meta: TrackMeta, ahead: boolean): Promise<unknown> {
    if (!ahead) return Promise.race([search, sleep(timing.nativeMs).then(() => null)]);
    return new Promise((resolve) => {
      const poll = setInterval(() => {
        if (!playingNow(win.document, meta)) return;
        clearInterval(poll);
        sleep(timing.nativeMs).then(() => resolve(null));
      }, 250);
      search.then((v) => { clearInterval(poll); resolve(v); });
    });
  }

  async function onColorLyrics(res: Response, id: string): Promise<Response | null> {
    if (res.ok) {
      const raw = await res.clone().json();
      const l = parseColorLyrics(raw);
      if (!l) return null;
      note(`dense ${id} ${raw?.lyrics?.isDenseTypeface} lang=${raw?.lyrics?.language} provider=${raw?.lyrics?.providerDisplayName}`);
      const meta = await metaFor(id);
      await settled();
      note(`lyrics ${id} ${l.syncType} script=${songScript(l.lines, l.language)} meta=${meta ? 'yes' : 'no'}`);
      // Dev kit: Unison's own lines and timing in place of Spotify's, untouched.
      if (DEVKIT && config.unisonOnly && meta && l.syncType !== 'UNSYNCED') {
        const u = (await call('unisonLyrics', meta, timing.lookupMs)) as FoundLyrics | null;
        note(`unison-only ${id} ${u ? (u.words ? 'word-timed' : u.synced ? 'line-timed' : 'plain') : 'none'}`);
        if (u?.synced) {
          emit('lyrics', { id, lines: u.lines.map((x) => x.text), language: sungLanguage(l.language, meta.languages), source: 'Unison', kind: 'upgraded', ...(u.credit ? { credit: u.credit } : {}), ...timesOf(u) });
          return json(buildColorLyrics(u, l.language, raw), res);
        }
      }
      // Romanized lyrics for a song written in another script: restore the original script.
      const ours = !spotifyOnly.has(id);
      const lang = ours && meta ? romanizedLanguage(l.lines, meta, l.language) : null;
      if (meta && lang) {
        const ahead = !playingNow(win.document, meta);
        const native = (await nativeWithin(
          call('restoreNative', { meta: { ...meta, languages: [lang] }, lines: l.lines, times: l.times, synced: l.syncType !== 'UNSYNCED' }, timing.nativeAheadMs),
          meta,
          ahead,
        )) as NativeResult | null;
        if (ahead) note(`native ${id} asked ahead of play`);
        note(`native ${id} ${native ? (native.aligned ? 'aligned' : 'own-timing') + ' ' + native.source : 'none/late'}`);
        if (native) {
          // Spotify's own lines go along, line for line with ours: their English words are kept
          // in our romanization (lineStore.resolve).
          // A copy with its own timing: paired by start time instead.
          const shown = native.aligned ? l.lines : pairByTime(native.lines, l.lines, l.times);
          emit('lyrics', { id, lines: native.lines.map((x) => x.text), language: lang, source: native.source, kind: 'restored', ...(shown.some(Boolean) ? { shown } : {}), ...(native.credit ? { credit: native.credit } : {}), ...timesOf(native) });
          return json(buildColorLyrics(native, lang, raw), res);
        }
      }
      // Unsynced lyrics: a synced copy elsewhere is better, when it is the same words. The copy
      // was found by title, artist and length; Spotify's own lyrics are here to check it
      // against (sameLyrics), so a different song of that name never takes their place. In
      // another script it can't be checked this way, and isn't taken: the restoration above
      // is where a copy in the song's own script is checked, line by line.
      if (l.syncType === 'UNSYNCED' && ours && meta) {
        const found = (await call('findLyrics', meta, timing.upgradeMs)) as FoundLyrics | null;
        if (found?.synced) {
          const theirs = found.lines.map((x) => x.text);
          const same = songScript(theirs) === songScript(l.lines, l.language) && sameLyrics(l.lines, theirs);
          note(`upgrade ${id} ${same ? 'taken' : 'refused: not the same words'} ${found.source}`);
          if (same) {
            emit('lyrics', { id, lines: theirs, language: sungLanguage(l.language, meta?.languages), source: found.source, kind: 'upgraded', ...(found.credit ? { credit: found.credit } : {}), ...timesOf(found) });
            return json(buildColorLyrics(found, l.language, raw), res);
          }
        }
      }
      emit('lyrics', { id, lines: l.lines, language: sungLanguage(l.language, meta?.languages), source: 'spotify', kind: 'spotify', ...(l.syncType !== 'UNSYNCED' ? { times: l.times } : {}) });
      return null;
    }
    if (res.status !== 404) return null;
    await settled();
    if (spotifyOnly.has(id)) return null;
    const meta = await metaFor(id);
    if (!meta) return null;
    const found = (await call('findLyrics', meta, timing.lookupMs)) as FoundLyrics | null;
    note(`missing ${id} ${found?.lines.length ? (found.synced ? 'synced ' : 'unsynced ') + found.source : 'none'}`);
    emit('missing', { id, found: !!found?.lines.length });
    if (!found?.lines.length) return null;
    const language = meta.languages[0] ?? null;
    emit('lyrics', { id, lines: found.lines.map((l) => l.text), language, source: found.source, kind: 'found', ...(found.credit ? { credit: found.credit } : {}), ...timesOf(found) });
    return json(buildColorLyrics(found, language), res);
  }

  function onGraphql(res: Response) {
    if (!res.ok) return;
    // Off the main path: Spotify gets its response now; we read the copy when we can.
    res.clone().json().then((j) => {
      const found = harvestTracks(j);
      for (const h of found) hints.set(h.id, h);
      if (found.length) note(`graphql ${found.length} tracks`);
      while (hints.size > 2000) hints.delete(hints.keys().next().value!);
    }, () => {});
  }

  const realFetch = win.fetch;
  /**
   * Spotify's last request for lyrics, to ask for another song's the same way. Spotify loads a
   * song's lyrics only for its lyrics view or its Now Playing card; with its Queue or Connect
   * panel in that card's place it loads none (seen 2026-12-21), and the mini player has nothing
   * to show. Its request (its own sign-in, in its own page) is made again for that song, once,
   * and the answer goes the usual way (onColorLyrics). Nothing is kept beyond this page.
   */
  let lyricsAsk: { url: string; headers: [string, string][] } | null = null;
  // Before any (the Queue open since the page loaded): the address built on the server Spotify
  // asks for a song's details, with that request's sign-in.
  let detailsAsk: { origin: string; headers: [string, string][] } | null = null;
  const lyricsAsked = new Set<string>();
  const headersOf = (input: unknown, init: RequestInit | undefined) => {
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    return headers;
  };
  const SIGN_IN = /^(authorization|client-token|app-platform|spotify-app-version)$/i;
  const remember = (kind: 'lyrics' | 'metadata', url: string, input: unknown, init: RequestInit | undefined) => {
    const headers = headersOf(input, init);
    if (kind === 'lyrics') lyricsAsk = { url, headers: [...headers] };
    else if (headers.has('authorization')) detailsAsk = { origin: new URL(url).origin, headers: [...headers].filter(([k]) => SIGN_IN.test(k)) };
  };
  function loadLyrics(id: unknown) {
    if (typeof id !== 'string' || !/^[0-9A-Za-z]{22}$/.test(id) || lyricsAsked.has(id)) return;
    let url: string;
    let headers: [string, string][];
    if (lyricsAsk) {
      url = lyricsAsk.url.replace(/(\/color-lyrics\/v2\/track\/)[0-9A-Za-z]{22}/, `$1${id}`);
      headers = lyricsAsk.headers;
      if (!url.includes(id)) return;
    } else if (detailsAsk) {
      url = `${detailsAsk.origin}/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`;
      headers = [...detailsAsk.headers, ['accept', 'application/json']];
    } else return;
    lyricsAsked.add(id);
    note(`lyrics asked for ${id}${lyricsAsk ? '' : ' (built)'}`);
    void win.fetch(url, { headers, credentials: 'include' }).catch(() => {});
  }
  win.fetch = async function (this: unknown, ...args: Parameters<typeof fetch>) {
    const input = args[0];
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    const asked = classify(url);
    if (asked?.kind === 'lyrics') lyricsAsked.add(asked.id);
    if (asked?.kind === 'lyrics' || asked?.kind === 'metadata') try { remember(asked.kind, url, input, args[1]); } catch { /* not ours to break */ }
    const res = await realFetch.apply(this, args);
    try {
      const req = asked;
      if (req?.kind === 'metadata') return (await onMetadata(res)) ?? res;
      if (req?.kind === 'lyrics') return (await onColorLyrics(res, req.id)) ?? res;
      if (req?.kind === 'graphql') onGraphql(res);
    } catch (e) {
      emit('error', String((e as Error)?.message || e));
    }
    return res;
  } as typeof fetch;
}
