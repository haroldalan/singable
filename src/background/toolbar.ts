// The toolbar button opens the popup on Spotify. From any other tab it goes to Spotify first:
// the tab that is playing, else the one used last, else a new one.
//
// The manifest declares no popup (wxt.config.ts removes it), so a click reaches onClicked.
// A Spotify tab is given the popup as a setting of that tab alone, which the browser drops by
// itself when the tab loads another page. Nothing here watches other tabs: no "tabs"
// permission (a new permission would switch the extension off for everyone until they agree
// to it) and no listener that wakes the background on every page load in the browser. The
// Spotify tab is known because it talks to us: every request from one marks it again, so a
// tab that lost the setting (a reload, back from another site) has it back by the next song.
// A click that still finds a Spotify tab without it sets it and opens the popup itself.

export const SPOTIFY_TABS = 'https://open.spotify.com/*';
const SPOTIFY = 'https://open.spotify.com/';
/** The popup's page (entrypoints/popup). */
const POPUP = 'popup.html';

type Tab = Partial<Pick<chrome.tabs.Tab, 'id' | 'windowId' | 'audible' | 'url'>> & { lastAccessed?: number };

const isSpotify = (url?: string) => !!url?.startsWith(SPOTIFY);

/** The Spotify tab to go to: one that is playing, else the one used last. */
export function spotifyTabToShow<T extends Tab>(tabs: T[]): T | null {
  const usable = tabs.filter((t) => t.id !== undefined);
  const rank = (t: T) => (t.audible ? 1e15 : 0) + (t.lastAccessed ?? 0);
  return usable.reduce<T | null>((best, t) => (!best || rank(t) > rank(best) ? t : best), null);
}

/** Tab id -> the document last marked (Chrome names each loaded page; Firefox doesn't). */
const marked = new Map<number, string>();

/** A Spotify tab sent a request: the toolbar button opens the popup there. */
export function markSpotifyTab(sender: chrome.runtime.MessageSender): void {
  const id = sender.tab?.id;
  if (id === undefined || !isSpotify(sender.tab?.url ?? sender.url)) return;
  const doc = (sender as { documentId?: string }).documentId;
  // Once per loaded page where the browser tells pages apart; otherwise every time (it is cheap).
  if (doc && marked.get(id) === doc) return;
  if (doc) marked.set(id, doc);
  void chrome.action.setPopup({ tabId: id, popup: POPUP }).catch(() => { marked.delete(id); });
}

/** What a press of the toolbar button did (for the dev kit's toolbarClick; a real click ignores it). */
export interface Pressed {
  /** The Spotify tab the popup was opened on: the one clicked, one gone to, or a new one. */
  spotifyTab: number | null;
  how: 'here' | 'went' | 'opened';
  /** 'opened', or why the browser wouldn't open it from here (the next click does). */
  popup: string;
}

/**
 * Opens the popup on a Spotify tab that is the active tab of its window. Set and opened
 * without waiting in between: Firefox opens a popup only while the click is being handled.
 * Where it can't be opened from here, it is set all the same, and the next click opens it.
 */
async function popupOn(tabId: number, windowId?: number): Promise<string> {
  const set = chrome.action.setPopup({ tabId, popup: POPUP });
  const open = chrome.action.openPopup ? chrome.action.openPopup(windowId === undefined ? undefined : { windowId }) : Promise.reject(new Error('no action.openPopup in this browser'));
  const [, opened] = await Promise.allSettled([set, open]);
  return opened.status === 'fulfilled' ? 'opened' : String((opened.reason as Error)?.message || opened.reason);
}

/** A press of the toolbar button on `tab` (the active tab of the window it was pressed in). */
export async function pressed(tab: Tab): Promise<Pressed> {
  // A Spotify tab the popup wasn't set on yet (it hasn't said anything since it loaded).
  if (tab.id !== undefined && isSpotify(tab.url)) return { spotifyTab: tab.id, how: 'here', popup: await popupOn(tab.id, tab.windowId) };

  const tabs = await chrome.tabs.query({ url: SPOTIFY_TABS });
  const found = spotifyTabToShow(tabs);
  if (found?.id !== undefined) await chrome.tabs.update(found.id, { active: true });
  const go = found ?? (await chrome.tabs.create({ url: SPOTIFY }));
  // In another window (or Spotify installed as an app): that window comes forward.
  if (go.windowId !== undefined && go.windowId !== tab.windowId) await chrome.windows.update(go.windowId, { focused: true });
  // One click does both: Spotify in front, and the popup open on it.
  return { spotifyTab: go.id ?? null, how: found ? 'went' : 'opened', popup: go.id === undefined ? 'no tab' : await popupOn(go.id, go.windowId) };
}

export function startToolbar(): void {
  chrome.action.onClicked.addListener((tab) => {
    void pressed(tab).catch((e) => console.warn('[spotify-karaoke] toolbar button:', e));
  });
  chrome.tabs.onRemoved.addListener((id) => { marked.delete(id); });
}
