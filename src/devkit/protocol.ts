// The dev kit: lets a developer (or an agent driving the browser) do from Spotify's page
// what otherwise needs the popup or chrome://extensions: read the extension's state, change
// settings, run the popup's actions, clear or forget cached results, reload the extension.
//
// Built into development builds only (`npm run dev`, `npm run build:devkit`). In production
// builds DEVKIT is false and every dev kit path is compiled out.
//
//   page (MAIN world)  window.__skDev.op(...)
//     -> window.postMessage   { tag: DEVKIT_TAG, dir: 'req' }
//   content script      answers page-side ops, forwards the rest
//     -> chrome.runtime.sendMessage { skDev: true, op, args }
//   background          extension-side ops (reload, cache, logs)

export const DEVKIT: boolean = import.meta.env.MODE !== 'production';

export const DEVKIT_TAG = 'spotify-karaoke-devkit';

export interface DevReq {
  tag: typeof DEVKIT_TAG;
  dir: 'req';
  id: number;
  op: string;
  args?: unknown;
}

export interface DevRes {
  tag: typeof DEVKIT_TAG;
  dir: 'res';
  id: number;
  ok: boolean;
  value?: unknown;
  error?: string;
}

/** A request from the content script to the background. */
export interface DevBackgroundReq {
  skDev: true;
  op: string;
  args?: unknown;
}

export type DevAnswer = { ok: true; value: unknown } | { ok: false; error: string };

export const isDevReq = (d: unknown): d is DevReq => !!d && (d as DevReq).tag === DEVKIT_TAG && (d as DevReq).dir === 'req';
export const isDevRes = (d: unknown): d is DevRes => !!d && (d as DevRes).tag === DEVKIT_TAG && (d as DevRes).dir === 'res';

/** What `__skDev.help()` prints: every op, its arguments, and what it does. */
export const HELP: Record<string, string> = {
  'help()': 'This list.',
  'status()': "What the popup shows: the page's status (song, source, reload offer), settings, version, sources' health, storage.",
  'state()': "The content script's state: songs it knows, where the lyrics on screen came from, the view, the switcher.",
  'settings(patch?)': 'Reads the settings, or changes them first (e.g. { allLines: true }). Same as the popup.',
  'mode(m)': "Sets the mode: 'original' | 'romanized' | 'translated'.",
  'popup(req)': "Sends the popup's request to this page: { sk: 'page-status' | 'search-again' | 'not-this-song', on } | { sk: 'reload', when: 'now' | 'after-song' | 'cancel' }.",
  'searchAgain()': "The popup's Search again, for the song playing.",
  'notThisSong(on = true)': "The popup's Not this song (on) or its Undo (false), for the song playing.",
  'process(lines, language?, translateTo?)': "Romanizes and translates lines the way a song's are (uncached), and returns the result with any error: for a translation that fails.",
  'race()': "Asks Google's translation and the AI's for the song on screen at the same moment, with nothing cached on this device, and says how long each took.",
  'both({ id?, target?, waitMs? })': "Google's translation and the AI's, in full, of a song this page has seen (track id; default: the one on screen) into target (default: the setting): to compare them line by line. The AI's comes as the server sent it and as shown (swapped neighbours put back); a queued song is waited for.",
  'breakNetwork(match?, delayMs?)': "Makes the background's requests fail when their address contains one of match, as if the service were unreachable: ['googleapis.com'] is Google Translate and its backup, ['workers.dev'] the AI server. With delayMs they are answered that much later instead (['music.youtube', 'lrclib'], 4000: the original script arrives late). No argument: all go through again.",
  'sources()': "What YouTube Music, LRCLIB and Unison have for the song playing: synced or not, lines, and the share of lines in the song's script; Unison's also whether it is this recording (ISRC), timed word by word, and its credit (no cache, nothing changed).",
  'bench(id, netease?)': "The lyrics benchmark for a track this page has loaded (visit /track/<id> first): what Spotify has, what our search would find without it (uncached), each source and the NetEase candidates given, each judged against Spotify's lyrics by words and line times. Numbers only. { pending } while the page hasn't the song's details or lyrics yet.",
  'pipLab({ do, ... })': "Mini player experiments, run in the content script: 'arm' (width?, height?, preferInitial?) puts a test button on the page whose real click (or Alt+Shift+M on the page) opens a picture-in-picture window with play/pause and next buttons; 'result' says whether it opened, its size, frame rates in the window and the page, timers, clock messages a second and the audio clock; 'resize' (width, height); 'click' (testid) clicks one of Spotify's controls as a button in the window would; 'auto' asks Chrome to open it on a tab switch; 'look' copies Spotify's styles into the window and reports its font and colours; 'close'. Findings: docs/mini-player-findings.md.",
  'tabAway(url?)': 'Puts another tab in front of Spotify\'s (a real tab switch, in Chrome and Firefox), opening one if needed. tabBack() brings Spotify\'s back.',
  'seedNone()': 'Puts the song playing into the "no lyrics anywhere" state (a finished lookup that found nothing), to test Search again on a song the sources do have. Reload the page after.',
  'forget(id?)': 'Forgets every cached result for one track (default: the one playing), so its next load searches afresh.',
  'fresh()': 'forget() the song playing, then reload this page so Spotify asks for its lyrics again. Reloading stops the music if this tab plays it.',
  'clearCache()': "The popup's Clear cache.",
  'resetData()': "The popup's Reset data: settings, Not this song choices and the cache.",
  'cacheKeys(filter?)': 'Cache keys (optionally only those containing filter), newest first.',
  'cacheGet(key)': 'One cache entry as stored.',
  'health()': "Whether each outside service is answering.",
  'log(n = 50)': "The last n decisions: the page script's (__skLog) and the background's request log.",
  'toolbarClick({ tabId?, delay? })': 'Presses the toolbar button as a click would, on the tab in front (or on tabId), closing any open popup first: says what it did, which tab is in front afterwards, and what the popup shows. Works from a Spotify tab in the background, so open another site in front first to test going to Spotify. delay (ms): press later and answer at once, to press with no Spotify tab open (close it meanwhile); toolbarResult() from the tab it opens says what happened.',
  'toolbarResult()': 'What the last toolbarClick did.',
  'popupText()': "The popup's text as it shows now, or null when it isn't open.",
  'closePopup()': 'Closes the popup if it is open.',
  'rawTiming(on?)': "Unison's word times on Spotify's lines kept on Unison's own clock, not moved to fit Spotify's line starts (reloads the page), to hear which is right.",
  'unisonOnly(on?)': "Songs show Unison's own lines and word timing in place of Spotify's (no matching, no clock correction), to judge Unison's timing by itself. Spotify keeps lyrics it already has: fresh() after turning it on.",
  'popupSize()': 'The open popup\'s width, height and anything overflowing it.',
  'reloadExtension()': 'Reloads the extension (picks up a new devkit build). Open Spotify tabs get the new scripts without a reload.',
};
