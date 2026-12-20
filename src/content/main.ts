import { linkCredit } from './credit';
import { call } from '../shared/messages';
import { loadSettings, loadSpotifyOnly, onSettingsChanged, onSpotifyOnlyChanged, saveSettings, setSpotifyOnly } from '../shared/settings';
import type { FoundLyrics, LyricsCredit, Mode, TimedWord, TrackMeta } from '../shared/types';
import type { LyricsKind } from '../page/channel';
import { Bridge } from './bridge';
import { modeForKey } from './keys';
import { LINE_SELECTOR, NONE, STYLE, decoration, lineText, viewScroller } from './decorate';
import { LEAD_MS, clockMs, clockPlaying, pauseState, pauseSweep, setClock, sweep, type SweepLine } from './sweep';
import { lightLines, litLooks, looksKnown, placeLines, unlight } from './litLine';
import { ALL_MODES, plainSong, switchFor } from './modes';
import { LineStore, normalizeLine, type Song } from './lineStore';
import { Pill, type Notice } from './pill';
import { View, type ViewState } from './view';
import { DEVKIT } from '../devkit/protocol';
import { serveDevkit, toBackground } from '../devkit/content';
import { pipLab } from '../devkit/pipLab';
import { hash } from '../shared/hash';
import { t } from '../shared/i18n';
import { colourSource, watchSongColours } from './colours';
import { expectedScript } from '../shared/scripts';
import { partsOf } from './mini/lines';
import { MiniPlayer, isOurWindow, pipApi, type MiniLyrics } from './mini/window';
import { fullScreenButton } from './mini/player';
import type { Palette } from '../shared/palette';
import { isEnglishLine } from '../shared/english';

/**
 * A reload Spotify needs before it shows a change: lyrics found by Search again, or the
 * listener's choice for a song ("Not this song" / "Undo"). `scheduled`: after this song.
 */
export type ReloadOffer = { scheduled: boolean; reason: 'found' | 'choice' } | null;

/** What the popup asks the page for. */
export interface PageStatus {
  build: string;
  /** The song in the player bar, when its details went past. */
  current: {
    /** The track id: a popup action names the song it was shown for. */
    id: string;
    name: string;
    artists: string[];
    /** No source has lyrics for it. */
    noLyrics: boolean;
    /** An instrumental (Spotify or LRCLIB says so): there are no lyrics to find. */
    instrumental: boolean;
    /** The lyrics on screen came from us: found, restored to their own script, or a synced copy. */
    ours: { kind: Exclude<LyricsKind, 'spotify'>; source: string; credit?: LyricsCredit } | null;
    /** The listener sent this song back to Spotify ("Wrong lyrics?"). */
    spotifyOnly: boolean;
    /**
     * Lyrics the extension leaves as they are (see plainSong); null when it changes them or
     * doesn't know yet. 'romanized': in Latin letters though the song's language is written in
     * another script (its original script wasn't found), whatever plainSong says.
     */
    plain: 'latin' | 'same' | 'romanized' | null;
    /** The song's language, as far as is known (the popup romanizes its title with it). */
    language: string | null;
    /** Who translated the lines shown for the target language: the AI, Google, Google then the AI, or none yet. */
    translator: 'ai' | 'google' | 'both' | null;
  } | null;
  /** Lyrics found, or a choice made, that Spotify shows after a reload. */
  reload: ReloadOffer;
  /** Last time the page script reported anything (ms), 0 when never. */
  pageSeenAt: number;
  /** Last time lyrics went past (ms), 0 when never. */
  lyricsSeenAt: number;
  linesOnScreen: number;
}

/**
 * The popup's word on lyrics shown as they are (PageStatus.current.plain). Lyrics in Latin
 * letters for a song whose language has a script of its own (Tamil, Korean) are a romanized
 * copy whose original script wasn't found: never "already in Tamil". The song's language is
 * the lyrics' own, failing that the track's; lines that read as English are English, whatever
 * the tag says.
 */
export function plainStatus(song: Song, meta: TrackMeta, targetLang: string): 'latin' | 'same' | 'romanized' | null {
  const plain = plainSong(song, targetLang);
  if (!plain) return null;
  const worded = song.lines.filter((l) => /\p{L}/u.test(l));
  const english = worded.filter(isEnglishLine).length >= worded.length * 0.6;
  const script = english ? null : expectedScript(song.language ? [song.language] : meta.languages);
  return script ? 'romanized' : plain;
}

/** Who translated the lines on screen for the target language (lineStore's resolve: the AI's over Google's). */
export function translatorOf(song: Song, s: { targetLang: string; aiTranslations: boolean }): 'ai' | 'google' | 'both' | null {
  const t = s.targetLang;
  if (s.aiTranslations && song.ai[t]) return (song.aiFrom?.[t] ?? 0) > 0 && song.translated[t] ? 'both' : 'ai';
  return song.translated[t] ? 'google' : null;
}

/** Popup → page requests. */
export type PageRequest =
  | { sk: 'page-status' }
  | { sk: 'search-again'; id?: string }
  | { sk: 'reload'; when: 'now' | 'after-song' | 'cancel' }
  | { sk: 'not-this-song'; on: boolean; id?: string };

const BUILD = `${chrome.runtime.getManifest().version}${import.meta.env.MODE === 'production' ? '' : `-${import.meta.env.MODE}`}`;

/**
 * A newer copy of this script, added to an open tab on install or update, announces itself
 * with this event; the one already running (cut off from the extension) steps aside.
 */
const TAKEOVER = 'spotify-karaoke:takeover';

/** "Add lyrics" for a song LRCLIB doesn't have: the LRCLIB uploader, prefilled. */
function lrclibUploadUrl(meta: TrackMeta): string {
  const u = new URL('https://lrclibup.boidu.dev/');
  u.searchParams.set('title', meta.name);
  u.searchParams.set('artist', meta.artists.join(', '));
  if (meta.album) u.searchParams.set('album', meta.album);
  if (meta.durationMs) u.searchParams.set('duration', String(Math.round(meta.durationMs / 1000)));
  return u.toString();
}

/** Spotify's full lyrics view is open (its Lyrics button is on, or its media switch says lyrics). */
function lyricsViewOpen(doc: Document = document): boolean {
  const b = doc.querySelector<HTMLElement>('[data-testid="lyrics-button"]');
  return (
    (!!b && (b.getAttribute('data-active') === 'true' || b.getAttribute('aria-pressed') === 'true')) ||
    !!doc.querySelector('[role="radiogroup"] [role="radio"][value="lyrics"][aria-checked="true"]')
  );
}

/** The song in Spotify's player bar: its title, and its artists when they can be read. */
function nowPlaying(): { title: string; artists: string[] } {
  const bar = document.querySelector('[data-testid="now-playing-widget"]') ?? document.querySelector('[data-testid="now-playing-bar"]');
  const title = bar?.querySelector('[data-testid="context-item-link"]')?.textContent?.trim() ?? '';
  const artists = [...(bar?.querySelectorAll('a[href*="/artist/"]') ?? [])].map((a) => a.textContent?.trim() ?? '').filter(Boolean);
  return { title, artists };
}

/** Whether these details are the song in the player bar (by title and, when shown, artist). */
function isNowPlaying(m: TrackMeta, np = nowPlaying()): boolean {
  return !!np.title && m.name === np.title && (!np.artists.length || m.artists.some((a) => np.artists.includes(a)));
}

/** O / R / T switch modes while lyrics are on screen in `win`, outside text fields. */
function listenForKeys(win: Window, lyricsShown: () => boolean, pick: (m: Mode) => void, signal: AbortSignal) {
  win.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || !lyricsShown()) return;
    const mode = modeForKey(e);
    const t = e.target as HTMLElement | null;
    if (!mode || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
    pick(mode);
  }, { signal });
}

/** The mini player button's icon: a window with a smaller one in its corner (Spotify's own sign for it). */
function miniIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M16 2.45c0-.8-.65-1.45-1.45-1.45H1.45C.65 1 0 1.65 0 2.45v11.1C0 14.35.65 15 1.45 15h5.557v-1.5H1.5v-11h13V7H16z', 'M15.25 9.007a.75.75 0 0 1 .75.75v4.493a.75.75 0 0 1-.75.75H9.325a.75.75 0 0 1-.75-.75V9.757a.75.75 0 0 1 .75-.75z']) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

export async function startContent(): Promise<void> {
  // An older copy in this tab (before an update) steps aside first.
  document.dispatchEvent(new CustomEvent(TAKEOVER));
  const life = new AbortController();
  const { signal } = life;
  // Before Spotify's own listeners (this runs at document_start): the switcher's arrow keys are
  // its own, never Spotify's seeking too.
  let pillKeys: Pill | null = null;
  window.addEventListener('keydown', (e) => void pillKeys?.takeKey(e), { capture: true, signal });
  // A newer copy may announce itself while this one still loads its settings: it must be heard.
  let takenOver = false;
  document.addEventListener(TAKEOVER, () => { takenOver = true; }, { once: true });

  // Settings and the song lists reach the page before Spotify's first requests are decided.
  const [loaded, known, sentBack] = await Promise.all([
    loadSettings(),
    Promise.race([call('knownNoLyrics', {}), new Promise<{ none: string[]; instrumental: string[] }>((r) => setTimeout(() => r({ none: [], instrumental: [] }), 500))])
      .catch(() => ({ none: [] as string[], instrumental: [] as string[] })),
    loadSpotifyOnly(),
  ]);
  if (signal.aborted || takenOver) return;
  let settings = loaded;
  /** The non-translated mode last chosen: what "Original" on a Latin-script song goes back to. */
  let lastPlain: Mode = settings.mode === 'translated' ? 'romanized' : settings.mode;
  const noLyrics = new Set<string>(known.none);
  /** LRCLIB lists them as instrumentals (the notice and the popup say so). */
  const instrumental = new Set<string>(known.instrumental);
  let spotifyOnly = new Set<string>(sentBack);
  /** As the page loaded: a choice undone before reloading needs no reload. */
  const spotifyOnlyAtLoad = new Set<string>(sentBack);
  const finding = new Map<string, Promise<FoundLyrics | null>>();
  const metas = new Map<string, TrackMeta>();
  /** Songs whose lyrics view came back empty this session, by id. */
  const missing = new Map<string, TrackMeta>();
  /** Where each song's lyrics on screen came from. */
  /**
   * Each track's lyrics as the page last gave them: where they came from, their credit, and for
   * the word sweep (sweep.ts) their lines with their start times and, when known, word times.
   */
  type Kind = { kind: LyricsKind; source: string; credit?: LyricsCredit; lines?: string[]; times?: number[]; words?: TimedWord[][] };
  const kinds = new Map<string, Kind>();
  /**
   * Word timing (Unison's) for a song's lyrics that came without it (Spotify's own, most
   * often), while Word by word is on: kept with the lyrics it was laid onto, and dropped with
   * them when the page gives the song's lyrics again.
   */
  const timeWords = (id: string, of: Map<string, Kind> = kinds) => {
    const k = of.get(id);
    const meta = metas.get(id);
    if (!settings.wordSweep || !k?.times || !k.lines || k.words || !meta) return;
    const lines = k.lines.map((text, i) => ({ text, startMs: k.times![i] }));
    void call('wordTiming', { meta, lines, ...(DEVKIT && rawTiming ? { ownClock: true } : {}) }).then((r) => {
      if (!r || of.get(id) !== k) return;
      of.set(id, { ...k, words: r.words });
      render();
      if (of !== kinds) mini.refresh();
    }).catch(() => {});
  };
  /**
   * Lyrics Search again found, which Spotify shows only after its page reloads: the mini
   * player shows them now (that reload would close it).
   */
  const foundHere = new Map<string, Kind>();
  /** Dev kit (bench): Spotify's own lines and times for each track, as the page first gave them. */
  const spotifyRaw = new Map<string, { kind: string; lines: string[]; times?: number[] }>();
  /** Track id -> its lyrics in the store (for the popup's row). */
  const songOf = new Map<string, Song>();
  const remember = (id: string, song: Song) => {
    songOf.delete(id);
    songOf.set(id, song);
    if (songOf.size > 300) songOf.delete(songOf.keys().next().value!);
  };
  /** The no-lyrics notice's state for a song (searching, nothing, found). */
  let notice: { id: string; caption: string; searching?: boolean; found?: boolean } | null = null;
  /** Songs whose "Add lyrics to LRCLIB" was followed this session. */
  const added = new Set<string>();
  let reload: ReloadOffer = null;
  /** The song the reload offer is about: it is that song's offer, not the next one's. */
  let reloadFor: string | null = null;
  let reloadTimer: ReturnType<typeof setInterval> | undefined;
  let pageSeenAt = 0;
  let lyricsSeenAt = 0;
  /** Dev kit: Unison's word times on Spotify's lines kept on Unison's own clock (not moved to fit Spotify's line starts). */
  const RAW_TIMING = 'sk-dev-raw-timing';
  const rawTiming = DEVKIT && (() => { try { return sessionStorage.getItem(RAW_TIMING) === '1'; } catch { return false; } })();
  /** Dev kit: Unison's own lyrics and timing in place of Spotify's (PageConfig.unisonOnly); kept for the tab across reloads. */
  const UNISON_ONLY = 'sk-dev-unison-only';
  let unisonOnly = DEVKIT && (() => { try { return sessionStorage.getItem(UNISON_ONLY) === '1'; } catch { return false; } })();
  const pageConfig = () => ({ spotifyOnly: [...spotifyOnly], ...(DEVKIT && unisonOnly ? { unisonOnly } : {}) });

  const store = new LineStore(
    (req) => call('process', req),
    settings,
    (req) => call('aiTranslate', req).then((r) => 'translated' in r
      ? { translated: r.translated, gaps: r.gaps }
      : { translated: null, retry: r.unavailable === 'paused' || r.unavailable === 'failed' || r.unavailable === 'queued' }),
    // As a song's lyrics load: whether the server already has it (then Google isn't asked).
    (req) => call('aiLookup', req).then((r) => ('translated' in r ? { translated: r.translated, gaps: r.gaps } : { translated: null })),
  );

  /** The song's colours (Spotify's lyric colours, else the cover's): the mini player's. */
  let songPalette: Palette | null = null;
  /** Counts the store's changes: the mini player's lines are worked out again after one. */
  let storeVersion = 0;

  const find = (meta: TrackMeta): Promise<FoundLyrics | null> => {
    let p = finding.get(meta.id);
    if (!p) {
      p = call('findLyrics', meta).then(
        (found) => {
          if (!found) {
            noLyrics.add(meta.id);
            // Nothing found: an instrumental, by LRCLIB's word? The notice says so.
            void call('knownNoLyrics', {}).then((k) => {
              if (!k.instrumental.includes(meta.id) || instrumental.has(meta.id)) return;
              instrumental.add(meta.id);
              render();
            }).catch(() => {});
          }
          return found;
        },
        () => {
          finding.delete(meta.id); // unreachable sources: try again later
          return null;
        },
      );
      finding.set(meta.id, p);
    }
    return p;
  };

  /**
   * Songs whose original script is being looked for now: whether it took the place of
   * Spotify's romanized lines on screen. Lines drawn meanwhile aren't translated until this
   * is known (LineStore.addSong).
   */
  const restoring = new Map<string, Promise<boolean>>();

  const bridge = new Bridge(
    {
      findLyrics: find,
      ...(DEVKIT ? { unisonLyrics: (meta: TrackMeta) => call('unisonLyrics', meta) } : {}),
      restoreNative: (req) => {
        const id = req.meta.id;
        const found = call('restoreNative', req).then(
          (r) => {
            if (!r) return r;
            // Too late for the page: Spotify already drew its romanized lines. A copy that
            // matches them one for one goes on screen now (the owner's call, 2026-11-10), over
            // Spotify's lines; any other waits for the song's next load. In time, the page
            // shows the copy itself (onLyrics).
            if (kinds.get(req.meta.id)?.kind === 'spotify' && r.aligned && r.overlay) {
              remember(req.meta.id, store.addRestored(req.lines, r.overlay, req.meta.languages[0] ?? null));
              kinds.set(req.meta.id, {
                kind: 'restored', source: r.source, ...(r.credit ? { credit: r.credit } : {}),
                lines: r.lines.map((x) => x.text), ...(r.synced ? { times: r.lines.map((x) => x.startMs) } : {}), ...(r.words ? { words: r.words } : {}),
              });
              timeWords(req.meta.id);
            }
            return r;
          },
          () => null,
        );
        const replaced = found.then(() => kinds.get(id)?.kind === 'restored');
        restoring.set(id, replaced);
        void replaced.then(() => { if (restoring.get(id) === replaced) restoring.delete(id); });
        return found;
      },
      onMeta(meta) {
        pageSeenAt = Date.now();
        metas.set(meta.id, meta);
        if (metas.size > 300) metas.delete(metas.keys().next().value!);
        // Lyrics that came just before their song's details: their word timing is asked for now.
        timeWords(meta.id);
        // Japanese needs a dictionary: load it while the song starts, not when its lines arrive.
        // (Only when romanization is wanted: in Original mode the dictionary, 18 MB, isn't needed.)
        if (meta.languages.includes('ja') && (settings.mode !== 'original' || settings.allLines)) void call('warm', { language: 'ja' }).catch(() => {});
        // Spotify has no lyrics: start looking now, before anyone opens the lyrics view.
        if (!meta.hasLyrics && !spotifyOnly.has(meta.id)) {
          void find(meta).then((found) => found && remember(meta.id, store.addSong(found.lines.map((l) => l.text), meta.languages[0] ?? null)));
        }
      },
      onLyrics: (l) => {
        pageSeenAt = lyricsSeenAt = Date.now();
        missing.delete(l.id);
        if (DEVKIT) {
          // Spotify's own lines: as they came, or (restored) the ones our copy took the place of.
          const theirs = l.kind === 'spotify' ? l.lines : l.kind === 'restored' && l.shown?.length === l.lines.length ? l.shown : null;
          if (theirs) spotifyRaw.set(l.id, { kind: l.kind ?? 'spotify', lines: theirs, ...(l.times ? { times: l.times } : {}) });
          else if (!spotifyRaw.has(l.id)) spotifyRaw.set(l.id, { kind: l.kind ?? 'spotify', lines: [] });
          if (spotifyRaw.size > 300) spotifyRaw.delete(spotifyRaw.keys().next().value!);
        }
        kinds.set(l.id, { kind: l.kind ?? 'spotify', source: l.source, ...(l.credit ? { credit: l.credit } : {}), lines: l.lines, ...(l.times ? { times: l.times } : {}), ...(l.words ? { words: l.words } : {}) });
        if (kinds.size > 300) kinds.delete(kinds.keys().next().value!);
        timeWords(l.id);
        // A restored copy on screen is a song in its own script: our romanization of it is the
        // main line, not Spotify's romanized lines.
        // Spotify's romanized lines, drawn while their original script is still being looked for:
        // not translated until that search answers.
        // A restored copy that matches Spotify's lines one for one keeps them alongside (their
        // English words stay English in our romanization).
        if (l.kind === 'restored' && l.shown?.length === l.lines.length) remember(l.id, store.addRestored(l.shown, l.lines, l.language));
        else remember(l.id, store.addSong(l.lines, l.language, (l.kind ?? 'spotify') === 'spotify' ? restoring.get(l.id) : undefined));
      },
      onMissing: (m) => {
        pageSeenAt = Date.now();
        const meta = metas.get(m.id);
        if (m.found) missing.delete(m.id);
        else if (meta) missing.set(m.id, meta);
        render();
      },
      // The song's clock: on a play, pause or seek, the sweep is put on it now.
      onClock(c) {
        if (setClock(c)) render();
        else aimLitTimer();
      },
      onAlive() {
        pageSeenAt ||= Date.now();
      },
      onError: (m) => console.warn('[spotify-karaoke] page:', m),
    },
    pageConfig(),
  );

  const style = document.createElement('style');
  style.id = 'spotify-karaoke-style';
  // Which build is running (for diagnostics): version, and -dev for `npm run dev` builds.
  style.dataset.skBuild = BUILD;
  style.textContent = STYLE;
  (document.head ?? document.documentElement).append(style);
  // The animated lengths our stylesheet declares with @property: Firefox may not take that from
  // an added stylesheet (Better Lyrics found), so they are registered here too (the second
  // registration of a name throws, harmlessly).
  for (const [name, syntax, initialValue] of [['--sk-p', '<number>', '0'], ['--sk-dim', '<number>', '1']]) {
    try { CSS.registerProperty({ name, syntax, inherits: name === '--sk-p', initialValue }); } catch { /* registered already */ }
  }

  const view = new View(store, settings);
  let lastView: ViewState = { lineCount: 0, anchor: null, container: null, song: null };

  /** A mode picked on the page (switcher or key). */
  function pick(mode: Mode) {
    const sw = switchFor(lastView.song, settings);
    // On a Latin-script song "Original" means "not translated": back to the last such mode.
    const next = mode === 'original' && sw && !sw.modes.includes('romanized') ? lastPlain : mode;
    if (next !== settings.mode) void saveSettings({ mode: next });
  }
  const pill = new Pill(pick);
  pillKeys = pill;

  /** The song now playing, by title and artist (the player bar carries no track id). */
  function currentMeta(): TrackMeta | null {
    const np = nowPlaying();
    return [...metas.values()].reverse().find((m) => isNowPlaying(m, np)) ?? null;
  }

  // ── Reloading: Spotify shows newly found lyrics (or drops ours) only after one ──
  function offerReload(reason: 'found' | 'choice', id: string) {
    cancelReload();
    reload = { scheduled: false, reason };
    reloadFor = id;
    render();
  }
  function cancelReload() {
    clearInterval(reloadTimer);
    reloadTimer = undefined;
    if (reload) reload = { ...reload, scheduled: false };
  }
  /** Reload when the song in the player bar changes. */
  function reloadAfterSong() {
    cancelReload();
    const np = nowPlaying();
    const key = `${np.title}\n${np.artists.join(',')}`;
    reload = { scheduled: true, reason: reload?.reason ?? 'found' };
    reloadTimer = setInterval(() => {
      const now = nowPlaying();
      if (now.title && `${now.title}\n${now.artists.join(',')}` !== key) location.reload();
    }, 500);
    render();
  }
  function reloadActions(): Notice['actions'] {
    return reload?.scheduled
      ? [{ label: t('cancel'), run: () => { cancelReload(); render(); } }, { label: t('reloadNow'), run: () => location.reload(), primary: true }]
      : [{ label: t('afterThisSong'), run: reloadAfterSong }, { label: t('reloadNow'), run: () => location.reload(), primary: true }];
  }

  // ── Search again ──
  async function searchAgain(meta: TrackMeta): Promise<boolean> {
    notice = { id: meta.id, caption: '', searching: true };
    added.delete(meta.id);
    render();
    const found = await call('retryLyrics', meta).catch(() => null);
    if (found) {
      noLyrics.delete(meta.id);
      instrumental.delete(meta.id);
      finding.delete(meta.id);
      bridge.setConfig(pageConfig());
      // Spotify keeps its earlier "no lyrics" for this song until the page loads again
      // (reopening the lyrics view doesn't ask again: checked live 2026-11-09).
      notice = { id: meta.id, caption: '', found: true };
      const lines = found.lines.map((l) => l.text);
      foundHere.set(meta.id, {
        kind: 'found', source: found.source, lines,
        ...(found.synced ? { times: found.lines.map((l) => l.startMs) } : {}),
        ...(found.words ? { words: found.words } : {}),
      });
      if (foundHere.size > 50) foundHere.delete(foundHere.keys().next().value!);
      remember(meta.id, store.addSong(lines, meta.languages[0] ?? null));
      timeWords(meta.id, foundHere);
      offerReload('found', meta.id);
    } else {
      notice = { id: meta.id, caption: t('stillNoLyrics') };
    }
    render();
    return !!found;
  }

  /** The notice for the song on screen, when its lyrics view is open and empty. */
  function currentNotice(): Notice | null {
    if (lastView.lineCount > 0 || !lyricsViewOpen()) return null;
    const np = nowPlaying();
    const meta = [...missing.values()].reverse().find((m) => isNowPlaying(m, np));
    return meta ? noticeFor(meta) : null;
  }

  /** What can be done for a song with no lyrics (Search again, add them to LRCLIB, reload). */
  function noticeFor(meta: TrackMeta): Notice | null {
    if (spotifyOnly.has(meta.id)) return null;
    const search = { label: t('searchAgain'), run: () => void searchAgain(meta) };
    // Opens LRCLIB in a new tab; the notice says at once what to do on coming back.
    const add = { label: t('addLyricsLrclib'), href: lrclibUploadUrl(meta), run: () => { added.add(meta.id); render(); } };
    const mine = notice?.id === meta.id ? notice : null;
    if (mine?.found && reload && reloadFor === meta.id) {
      return {
        key: meta.id,
        caption: reload.scheduled ? t('reloadsWhenEnds') : t('whichStopsMusic', t('foundAfterReload')),
        actions: reloadActions(),
      };
    }
    // The two buttons keep their places in every state: only which one is highlighted changes.
    // Searching shows on the button that was pressed.
    const isInstrumental = meta.languages.includes('zxx') || instrumental.has(meta.id);
    if (mine?.searching) return { key: meta.id, caption: '', actions: [{ label: t('searching'), busy: true, primary: true }, ...(isInstrumental ? [] : [add])] };
    // Back from adding lyrics: searching is the next step.
    if (added.has(meta.id)) return { key: meta.id, caption: t('addedSearchAgain'), actions: [{ ...search, primary: true }, add] };
    // Spotify's own message already says there are no lyrics: only the ways forward here.
    // An instrumental, by Spotify's word (no linguistic content) or LRCLIB's: said, and only
    // searching again stays, in case it isn't one (adding lyrics to a piano piece makes no sense).
    const said = meta.languages.includes('zxx')
      ? t('spotifyInstrumental')
      : instrumental.has(meta.id) ? t('lrclibInstrumental') : '';
    if (isInstrumental) return { key: meta.id, caption: mine?.caption || said, actions: [search] };
    // Searching is the first step; once a search has found nothing, adding them is.
    return { key: meta.id, caption: mine?.caption || said, actions: mine?.caption ? [search, { ...add, primary: true }] : [{ ...search, primary: true }, add] };
  }

  /** The line the word sweep is on. */
  let swept: HTMLElement | null = null;

  /** A line of the lyrics swept: `el` on screen, at place `j` in `ours`. Null without word times. */
  function sweepAt(el: HTMLElement, j: number, ours: { lines?: string[]; times?: number[]; words?: TimedWord[][] }): SweepLine | null {
    if (el.hasAttribute('data-sk-wait') || !ours.times) return null;
    const words = ours.words?.[j];
    const startMs = ours.times[j];
    if (!words?.length || startMs == null) return null;
    return { el, text: lineText(el), startMs, nextStartMs: ours.times[j + 1] ?? null, words };
  }

  /** When each line is sung: its first word, else its start (never before the line before). */
  function startsOf(ours: { times?: number[]; words?: TimedWord[][] }): number[] {
    let floor = -Infinity;
    return (ours.times ?? []).map((t, j) => (floor = Math.max(floor, ours.words?.[j]?.[0]?.startMs ?? t)));
  }

  /** The last lighting decision (dev kit). */
  let litDebug: Record<string, unknown> | null = null;
  /** The line last swept (dev kit). */
  let sweptLine: SweepLine | null = null;
  /** The next line change by the song's clock: when (song time), and its timer. */
  let litTimer: ReturnType<typeof setTimeout> | undefined;
  let nextChangeAt: number | null = null;
  /** Spotify's classes not all learned yet: another pass soon too. */
  let learnSoon = false;
  /** Aims the timer at the next line change by the clock as now read (each reading is fresher). */
  function aimLitTimer() {
    clearTimeout(litTimer);
    const now = clockMs(document);
    const change = nextChangeAt != null && now != null && clockPlaying() ? Math.max(0, nextChangeAt - now + 2) : Infinity;
    const wait = Math.min(change, learnSoon ? 250 : Infinity);
    if (wait < Infinity) litTimer = setTimeout(render, wait);
  }

  /** Passes made (dev kit: how busy the page keeps us). */
  let renders = 0;
  function render() {
    if (signal.aborted) return;
    renders++;
    const st = store.status(lastView.song);
    const translating = settings.mode === 'translated' || settings.allLines;
    const caption = translating && st.translateError
      ? /rate-limit/i.test(st.translateError) ? t('translationsPausedFew') : t('translationUnavailable')
      : undefined;
    const sw = switchFor(lastView.song, settings);
    const onLyrics = lastView.lineCount > 0 && lyricsViewOpen();
    // Lyrics that came with a credit (Unison): its names linked in Spotify's footer.
    const playing = currentMeta();
    const ours = playing ? kinds.get(playing.id) : undefined;
    linkCredit(onLyrics ? lastView.container : null, ours?.source ?? '', ours?.kind !== 'spotify' ? ours?.credit ?? null : null);
    // The line being sung: by the song's own clock while its lines are swept word by word (Spotify
    // lights lines up to half a second off the audio: litLine.ts); else the one Spotify lights.
    const els = onLyrics && lastView.container ? [...lastView.container.querySelectorAll<HTMLElement>(LINE_SELECTOR)] : [];
    const timed = settings.wordSweep && !!ours?.times && !!ours.lines && !!ours.words?.some((w) => w.length);
    const nowMs = timed ? clockMs(document) : null;
    const starts = timed ? startsOf(ours!) : [];
    const place = timed && els.length ? placeLines(els, ours!.lines!) : [];
    const lit = timed && els.length ? lightLines(document, els, place, starts, nowMs, LEAD_MS) : null;
    if (DEVKIT) litDebug = { nowMs: nowMs == null ? null : Math.round(nowMs), j: lit?.j ?? null, els: els.length, placed: place.filter((p) => p != null).length, first: place.find((p) => p != null) ?? null, at: Date.now(), looks: Object.keys(litLooks()).join(','), attrs: els.map((e, i) => e.getAttribute('data-sk-lit') ? `${i}${e.getAttribute('data-sk-lit')}` : '').filter(Boolean).join(' ') };
    if (!timed || !els.length) unlight(lastView.container ?? document);
    nextChangeAt = null;
    learnSoon = timed && els.length > 0 && !looksKnown();
    if (nowMs != null) {
      // The next line start after the clock's time (not after the line lit: a line not on screen
      // is lit as the one before it, whose next start has passed, and the timer would fire on
      // and on: seen 2026-11-29 as Firefox freezing for seconds).
      const next = starts.find((t) => t - LEAD_MS > nowMs);
      if (next != null) nextChangeAt = next - LEAD_MS;
    }
    aimLitTimer();
    // The word sweep on that line.
    // Only by the song's clock: without it (the song playing on another device, or not played
    // since the page loaded), no sweep.
    const line = onLyrics && lit ? sweepAt(lit.el, lit.j, ours!) : null;
    sweep(document, line, swept);
    swept = line?.el ?? null;
    sweptLine = line;
    // Before the sweep's first frame: a line swept on reopening the lyrics while paused starts held.
    pauseSweep(document, swept);
    pill.update({
      mode: sw?.mode ?? settings.mode,
      modes: sw?.modes ?? ALL_MODES,
      visible: settings.showPill && !!sw && onLyrics,
      // A translation that can't be had is said wherever the lyrics are, switcher or not.
      captionAlone: onLyrics,
      anchor: lastView.anchor,
      container: lastView.container,
      busy: st.pending,
      caption,
    });
    const n = currentNotice();
    pill.notice(n, n ? lastView.anchor : null, lastView.container);
    holdStill(n && lastView.anchor ? viewScroller(lastView.container) : null);
  }

  /** The lyrics view held still under our notice (see data-sk-still in decorate.ts). */
  let stilled: HTMLElement | null = null;
  function holdStill(el: HTMLElement | null) {
    if (el === stilled) return;
    stilled?.removeAttribute('data-sk-still');
    if (el) {
      el.setAttribute('data-sk-still', '');
      el.scrollTop = 0;
    }
    stilled = el;
  }

  view.onUpdate((v) => {
    lastView = v;
    render();
  });
  store.onChange(render);
  // Back from the LRCLIB tab: the notice now suggests searching.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); }, { signal });

  onSettingsChanged((s) => {
    if (signal.aborted) return;
    const sweepTurnedOn = s.wordSweep && !settings.wordSweep;
    settings = s;
    if (sweepTurnedOn) { const p = currentMeta(); if (p) timeWords(p.id); }
    if (s.mode !== 'translated') lastPlain = s.mode;
    store.setSettings(s);
    view.setSettings(s);
    for (const v of pipViews) v.setSettings(s);
    render();
    mini.refresh();
  });
  onSpotifyOnlyChanged((ids) => {
    if (signal.aborted) return;
    spotifyOnly = new Set(ids);
    bridge.setConfig(pageConfig());
    render();
  });

  listenForKeys(window, () => lastView.lineCount > 0 && lyricsViewOpen(), pick, signal);
  // The song's colours, for the toolbar icon and the popup.
  watchSongColours(document, (palette) => {
    songPalette = palette;
    void call('songColours', { palette }).catch(() => {});
  }, signal);

  // The popup: the song playing, Search again, Not this song, and the reload they lead to.
  const onMessage = (msg: unknown, _sender: chrome.runtime.MessageSender, reply: (r: unknown) => void) => {
    const req = msg as PageRequest | undefined;
    if (signal.aborted || !req || typeof req.sk !== 'string') return false;
    const m = currentMeta();
    if (req.sk === 'page-status') {
      const k = m ? kinds.get(m.id) : undefined;
      const current = m
        ? {
            id: m.id,
            name: m.name,
            artists: m.artists,
            // Lyrics on screen (Spotify's own, unsynced, are recorded as "none" by the search for a
            // synced copy) mean there are lyrics.
            noLyrics: (noLyrics.has(m.id) || missing.has(m.id)) && !kinds.has(m.id),
            instrumental: instrumental.has(m.id) || m.languages.includes('zxx'),
            ours: k && k.kind !== 'spotify' ? { kind: k.kind, source: k.source, ...(k.credit ? { credit: k.credit } : {}) } : null,
            spotifyOnly: spotifyOnly.has(m.id),
            plain: songOf.has(m.id) ? plainStatus(songOf.get(m.id)!, m, settings.targetLang) : null,
            language: songOf.get(m.id)?.language ?? m.languages.find((l) => l !== 'zxx') ?? null,
            translator: songOf.has(m.id) ? translatorOf(songOf.get(m.id)!, settings) : null,
          }
        : null;
      // An offer made for another song is not this song's: its Undo would act on the wrong one.
      const offer = reload && m && reloadFor === m.id ? reload : null;
      reply({ build: BUILD, current, reload: offer, pageSeenAt, lyricsSeenAt, linesOnScreen: lastView.lineCount } satisfies PageStatus);
      return false;
    }
    if (req.sk === 'search-again') {
      // The song changed since the popup showed its row: that click isn't for this song.
      if (!m || (req.id && req.id !== m.id)) { reply({ found: false }); return false; }
      void searchAgain(m).then((found) => reply({ found }));
      return true;
    }
    if (req.sk === 'reload') {
      if (req.when === 'now') location.reload();
      else if (req.when === 'after-song') reloadAfterSong();
      else { cancelReload(); render(); }
      reply({ reload });
      return false;
    }
    if (req.sk === 'not-this-song') {
      if (!m || (req.id && req.id !== m.id)) { reply({ ok: false }); return false; }
      void setSpotifyOnly(m.id, req.on).then((ids) => {
        spotifyOnly = new Set(ids);
        if (!req.on) { noLyrics.delete(m.id); instrumental.delete(m.id); finding.delete(m.id); }
        bridge.setConfig(pageConfig());
        // Undone before reloading: what's on screen is already right.
        if (spotifyOnly.has(m.id) === spotifyOnlyAtLoad.has(m.id)) {
          cancelReload();
          reload = null;
          render();
        } else offerReload('choice', m.id);
        reply({ ok: true, reload });
      }, () => reply({ ok: false }));
      return true;
    }
    return false;
  };
  chrome.runtime.onMessage.addListener(onMessage);

  if (DEVKIT) {
    /** The popup's request, answered here as the popup would get it. */
    const asPopup = (req: unknown) =>
      new Promise((resolve) => {
        let answered = false;
        const kept = onMessage(req, {} as chrome.runtime.MessageSender, (v) => { answered = true; resolve(v); });
        if (!kept && !answered) resolve(null);
      });
    serveDevkit({
      page: asPopup,
      pipLab: pipLab(),
      rawTiming: (on) => {
        try { if (on) sessionStorage.setItem(RAW_TIMING, '1'); else sessionStorage.removeItem(RAW_TIMING); } catch { /* private window */ }
        location.reload();
        return !!on;
      },
      unisonOnly: (on) => {
        unisonOnly = !!on;
        try { if (unisonOnly) sessionStorage.setItem(UNISON_ONLY, '1'); else sessionStorage.removeItem(UNISON_ONLY); } catch { /* private window */ }
        bridge.setConfig(pageConfig());
        return unisonOnly;
      },
      status: async () => ({
        build: BUILD,
        page: await asPopup({ sk: 'page-status' }),
        settings,
        health: await call('health', {}).catch((e) => String(e)),
        storage: await call('storage', {}).catch((e) => String(e)),
      }),
      state: () => {
        const m = currentMeta();
        return {
          build: BUILD,
          playing: m,
          kinds: Object.fromEntries(kinds),
          noLyrics: [...noLyrics],
          instrumental: [...instrumental],
          missing: [...missing.keys()],
          spotifyOnly: [...spotifyOnly],
          notice,
          reload,
          // The anchor's band holds Spotify's header element, which can't be sent: its edges only.
          view: { lineCount: lastView.lineCount, anchor: lastView.anchor && { ...lastView.anchor, band: lastView.anchor.band && { left: lastView.anchor.band.left, right: lastView.anchor.band.right, top: lastView.anchor.band.top, bottom: lastView.anchor.band.bottom } }, song: lastView.song?.key ?? null },
          lyricsViewOpen: lyricsViewOpen(),
          pill: pill.debugState(),
          colours: colourSource(),
          sweep: { current: lastView.current?.index ?? null, line: sweptLine && { startMs: sweptLine.startMs, next: sweptLine.nextStartMs, words: sweptLine.words.length, text: sweptLine.text.slice(0, 20) }, swept: swept?.getAttribute('data-sk-sweep') ?? null, pause: pauseState(), lit: litDebug, renders },
          songs: store.summary(),
        };
      },
      settings: async (patch) => {
        if (patch && typeof patch === 'object') await saveSettings(patch as Partial<typeof settings>);
        return loadSettings();
      },
      process: async (args) => toBackground('process', args),
      /**
       * Google's translation and the AI's for the song on screen, asked at the same moment
       * with nothing cached on this device: how long each takes to arrive.
       */
      race: async () => {
        const song = lastView.song;
        if (!song) throw new Error('race: no lyrics on screen');
        const forgotten = (await toBackground('uncache', { filter: hash(song.lines.join('\n')) })) as string[];
        const t0 = performance.now();
        const since = () => Math.round(performance.now() - t0);
        const [google, ai] = await Promise.all([
          call('process', { lines: song.lines, language: song.language, romanize: false, translateTo: settings.targetLang })
            .then((p) => ({ ms: since(), got: p.translated ? 'translated' : p.translateError ?? 'nothing' }), (e) => ({ ms: since(), got: String(e) })),
          call('aiTranslate', { lines: song.lines, language: song.language, target: settings.targetLang })
            .then((r) => ({ ms: since(), got: 'translated' in r ? 'translated' : r.unavailable }), (e) => ({ ms: since(), got: String(e) })),
        ]);
        return { lines: song.lines.length, language: song.language, script: song.script ?? null, forgotten: forgotten.map((k) => k.split(':')[0]), google, ai };
      },
      /** Google's translation and the AI's, in full, for a song the page has seen (by track id; default: the one on screen). */
      both: async (args) => {
        const a = (args ?? {}) as { id?: string; target?: string; waitMs?: number };
        const song = a.id ? songOf.get(a.id) : lastView.song;
        if (!song) throw new Error(a.id ? `both: no lyrics seen for ${a.id} (seen: ${[...songOf.keys()].slice(-8).join(', ')})` : 'both: no lyrics on screen');
        const meta = a.id ? metas.get(a.id) : currentMeta();
        const r = (await toBackground('both', { lines: song.lines, language: song.language, target: a.target ?? settings.targetLang, waitMs: a.waitMs })) as Record<string, unknown>;
        return { song: meta ? `${meta.name} · ${meta.artists.join(', ')}` : a.id ?? null, ...r };
      },
      sources: async () => {
        const m = currentMeta();
        if (!m) throw new Error('sources: no track playing');
        return toBackground('sources', { meta: m });
      },
      bench: async (args) => {
        const a = (args ?? {}) as { id?: string; netease?: unknown[] };
        const id = a.id ?? '';
        const meta = metas.get(id);
        if (!meta) return { pending: 'details' };
        const k = kinds.get(id);
        const raw = spotifyRaw.get(id);
        // Spotify has lyrics but hasn't given them to the page yet: ask again shortly.
        if (meta.hasLyrics && !raw && !k && !missing.has(id)) return { pending: 'lyrics' };
        const r = (await toBackground('bench', { meta, spotify: raw?.lines.length ? raw : null, netease: a.netease ?? [] })) as Record<string, unknown>;
        return {
          song: { id, name: meta.name, artists: meta.artists, durationS: Math.round(meta.durationMs / 1000), languages: meta.languages, hasLyrics: meta.hasLyrics, isrc: !!meta.isrc },
          // What the page showed for it, in the extension as it is (Spotify's, our restored copy, an upgrade, a find).
          shown: k ? { kind: k.kind, source: k.source } : null,
          spotifyKind: raw?.kind ?? null,
          ...r,
        };
      },
      seedNone: async () => {
        const m = currentMeta();
        if (!m) throw new Error('seedNone: no track playing');
        return toBackground('seedNone', { meta: m });
      },
      forget: async (args) => {
        const id = (args as { id?: string } | undefined)?.id ?? currentMeta()?.id;
        if (!id) throw new Error('forget: no track playing; pass an id');
        noLyrics.delete(id);
        instrumental.delete(id);
        missing.delete(id);
        finding.delete(id);
        kinds.delete(id);
        foundHere.delete(id);
        bridge.setConfig(pageConfig());
        return toBackground('forget', { id });
      },
    }, signal);
  }

  // Spotify's mini player (Document Picture-in-Picture) is a window of its own: decorate it too.
  const pip = (window as unknown as { documentPictureInPicture?: EventTarget & { window: Window | null } }).documentPictureInPicture;
  const pipViews = new Set<View>();
  const attachPip = (w: Window) => {
    const st = w.document.createElement('style');
    st.textContent = STYLE;
    (w.document.head ?? w.document.documentElement).append(st);
    const v = new View(store, settings, w.document);
    let lines = 0;
    v.onUpdate((s) => { lines = s.lineCount; });
    v.setWantRect(false);
    v.start();
    pipViews.add(v);
    listenForKeys(w, () => lines > 0, pick, signal);
    w.addEventListener('pagehide', () => { v.stop(); pipViews.delete(v); }, { once: true });
  };
  pip?.addEventListener('enter', (e) => {
    const w = (e as Event & { window: Window }).window;
    if (!isOurWindow(w)) attachPip(w);
  }, { signal });
  if (pip?.window) attachPip(pip.window);

  // ── The mini player: a floating window of the song's lines and Spotify's controls ──
  let miniMemo: { sig: unknown[]; value: MiniLyrics | null } = { sig: [], value: null };
  const miniLyrics = (): MiniLyrics | null => {
    const meta = currentMeta();
    const k = meta ? kinds.get(meta.id) ?? foundHere.get(meta.id) : undefined;
    const song = meta ? songOf.get(meta.id) : undefined;
    const sig = [meta?.id, k, song, storeVersion, settings];
    if (sig.length === miniMemo.sig.length && sig.every((x, i) => x === miniMemo.sig[i])) return miniMemo.value;
    let value: MiniLyrics | null = null;
    if (meta && k?.lines?.length && k.lines.some((l) => /\p{L}/u.test(l))) {
      // Each line as the lyrics view shows it, in the mode chosen there.
      const lines = k.lines.map((text) => {
        const r = song ? store.resolve(song, text) : null;
        return partsOf(text, r ? decoration(r.original, r.info, settings, r.aliased) : NONE);
      });
      const timed = !!k.times && k.times.length === k.lines.length;
      value = {
        // The lines as drawn, not the store's version: a change elsewhere in the store (the next
        // song translated ahead) would redraw every line and lose the listener's place.
        key: `${meta.id}\n${lines.map((l) => `${l.main}\t${l.under.join('\t')}`).join('\n')}\n${timed}`,
        lines,
        starts: timed ? startsOf(k) : null,
        words: timed && settings.wordSweep && k.words ? k.words : null,
      };
    }
    miniMemo = { sig, value };
    return value;
  };
  const mini = new MiniPlayer({
    lyrics: miniLyrics,
    notice: () => {
      const meta = currentMeta();
      if (!meta || kinds.has(meta.id) || foundHere.has(meta.id)) return null;
      // Spotify has none and our search found none (or is still looking: Search again shows it).
      const none = missing.has(meta.id) || noLyrics.has(meta.id) || (notice?.id === meta.id);
      if (!none) return null;
      const n = noticeFor(meta) ?? { key: meta.id, caption: '', actions: [] };
      return { ...n, instrumental: instrumental.has(meta.id) || meta.languages.includes('zxx') };
    },
    palette: () => songPalette,
    clock: () => ({ ms: clockMs(document), playing: clockPlaying() }),
    sung: (i) => { const m = currentMeta(); const song = m ? songOf.get(m.id) : undefined; if (song) store.playing(song, i); },
    lead: LEAD_MS,
  });
  store.onChange(() => { storeVersion++; mini.refresh(); });

  // Its button, beside Spotify's full screen button (only where the browser can open the window).
  const miniButton = document.createElement('button');
  miniButton.type = 'button';
  miniButton.dataset.skMini = '';
  miniButton.append(miniIcon());
  const labelButton = () => {
    const label = mini.isOpen ? t('miniClose') : t('miniOpen');
    miniButton.setAttribute('aria-label', label);
    miniButton.title = `${label} (${/Mac/i.test(navigator.platform) ? '⌥⇧M' : 'Alt+Shift+M'})`;
    miniButton.setAttribute('aria-pressed', String(mini.isOpen));
    miniButton.style.color = mini.isOpen ? '#1ed760' : '';
  };
  labelButton();
  mini.onToggle(labelButton);
  miniButton.addEventListener('click', () => void mini.toggle(), { signal });
  const placeMiniButton = () => {
    const fs = fullScreenButton();
    if (!fs || !pipApi() || (miniButton.isConnected && miniButton.nextElementSibling === fs)) return;
    // Spotify's own look for a button there: its classes, taken from the full screen button.
    miniButton.className = fs.className;
    fs.before(miniButton);
  };
  const miniTimer = setInterval(placeMiniButton, 1000);
  signal.addEventListener('abort', () => { clearInterval(miniTimer); miniButton.remove(); mini.close(); });
  placeMiniButton();
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat) return;
    // Typing (Spotify's search): on a Mac the keys write "Â" there.
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName))) return;
    e.preventDefault();
    void mini.toggle();
  }, { signal });

  // Step aside for a newer copy of this script.
  document.addEventListener(TAKEOVER, () => {
    life.abort();
    cancelReload();
    store.stop();
    view.stop();
    for (const v of pipViews) v.stop();
    pipViews.clear();
    pill.remove();
    bridge.dispose();
    style.remove();
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* cut off already */ }
  }, { once: true, signal });

  const begin = () => { if (!signal.aborted) view.start(); };
  if (document.body) begin();
  else document.addEventListener('DOMContentLoaded', begin, { once: true, signal });
}
