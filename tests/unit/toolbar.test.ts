// The toolbar button: on a Spotify tab the popup, anywhere else a way to Spotify.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markSpotifyTab, spotifyTabToShow, startToolbar } from '../../src/background/toolbar';

type Tab = { id?: number; windowId?: number; url?: string; audible?: boolean; lastAccessed?: number };

/** A browser with these Spotify tabs open; `click(tab)` presses the toolbar button on a tab. */
function browser(spotifyTabs: Tab[], opts: { openPopup?: () => Promise<void> } = {}) {
  let onClicked!: (tab: Tab) => void;
  const calls: [string, unknown][] = [];
  const note = (name: string) => async (arg: unknown) => { calls.push([name, arg]); };
  (globalThis as any).chrome = {
    action: {
      onClicked: { addListener: (fn: (tab: Tab) => void) => { onClicked = fn; } },
      setPopup: vi.fn(note('setPopup')),
      openPopup: vi.fn(opts.openPopup ?? note('openPopup')),
    },
    tabs: {
      query: async (q: unknown) => { calls.push(['query', q]); return spotifyTabs; },
      update: note('tabs.update'),
      create: async (o: unknown) => { calls.push(['tabs.create', o]); return { id: 77, windowId: 1 }; },
      onRemoved: { addListener() {} },
    },
    windows: { update: async (id: number, o: unknown) => { calls.push(['windows.update', [id, o]]); } },
  };
  startToolbar();
  return {
    calls,
    click: async (tab: Tab) => { onClicked(tab); for (let i = 0; i < 10; i++) await Promise.resolve(); },
  };
}

describe('the Spotify tab to go to', () => {
  it('is the one playing, else the one used last', () => {
    const a = { id: 1, lastAccessed: 100 };
    const b = { id: 2, lastAccessed: 300 };
    const playing = { id: 3, lastAccessed: 50, audible: true };
    expect(spotifyTabToShow([a, b])).toBe(b);
    expect(spotifyTabToShow([a, b, playing])).toBe(playing);
    expect(spotifyTabToShow([])).toBeNull();
    // A browser that doesn't say when a tab was used: still a tab, not nothing.
    expect(spotifyTabToShow([{ id: 7 }])).toEqual({ id: 7 });
  });
});

describe('a click on the toolbar button', () => {
  it('away from Spotify, goes to the open Spotify tab, brings its window forward and opens the popup there', async () => {
    const b = browser([{ id: 5, windowId: 2, url: 'https://open.spotify.com/', lastAccessed: 1 }]);
    await b.click({ id: 9, windowId: 1 }); // another site: its address isn't ours to see
    expect(b.calls).toEqual([
      ['query', { url: 'https://open.spotify.com/*' }],
      ['tabs.update', 5],
      ['windows.update', [2, { focused: true }]],
      ['setPopup', { tabId: 5, popup: 'popup.html' }],
      ['openPopup', { windowId: 2 }],
    ]);
  });

  it('in the same window, leaves the window alone', async () => {
    const b = browser([{ id: 5, windowId: 1, url: 'https://open.spotify.com/' }]);
    await b.click({ id: 9, windowId: 1 });
    expect(b.calls.map((c) => c[0])).toEqual(['query', 'tabs.update', 'setPopup', 'openPopup']);
  });

  it('opens Spotify when no tab has it, with the popup on the new tab', async () => {
    const b = browser([]);
    await b.click({ id: 9, windowId: 1 });
    expect(b.calls.slice(1)).toEqual([
      ['tabs.create', { url: 'https://open.spotify.com/' }],
      ['setPopup', { tabId: 77, popup: 'popup.html' }],
      ['openPopup', { windowId: 1 }],
    ]);
  });

  it('still goes to Spotify where the popup can\'t be opened from here', async () => {
    const b = browser([{ id: 5, windowId: 1, url: 'https://open.spotify.com/' }], { openPopup: async () => { throw new Error('no user gesture'); } });
    await b.click({ id: 9, windowId: 1 });
    expect(b.calls.map((c) => c[0])).toEqual(['query', 'tabs.update', 'setPopup']);
  });

  it('on a Spotify tab that has no popup yet, sets it and opens it: never a click that does nothing', async () => {
    const b = browser([]);
    await b.click({ id: 5, windowId: 1, url: 'https://open.spotify.com/track/x' });
    expect(b.calls).toEqual([
      ['setPopup', { tabId: 5, popup: 'popup.html' }],
      ['openPopup', { windowId: 1 }],
    ]);
  });

  it('survives a browser that won\'t open the popup from here: it is set, the next click opens it', async () => {
    const b = browser([], { openPopup: async () => { throw new Error('no user gesture'); } });
    await b.click({ id: 5, windowId: 1, url: 'https://open.spotify.com/' });
    expect(b.calls).toEqual([['setPopup', { tabId: 5, popup: 'popup.html' }]]);
  });
});

describe('a Spotify tab that talks to the background', () => {
  beforeEach(() => { browser([]); });
  const setPopup = () => (globalThis as any).chrome.action.setPopup as ReturnType<typeof vi.fn>;

  it('gets the popup, once per loaded page', () => {
    const sender = (documentId: string) => ({ tab: { id: 41, url: 'https://open.spotify.com/' }, documentId }) as never;
    markSpotifyTab(sender('doc-1'));
    markSpotifyTab(sender('doc-1'));
    expect(setPopup()).toHaveBeenCalledTimes(1);
    expect(setPopup()).toHaveBeenCalledWith({ tabId: 41, popup: 'popup.html' });
    // The tab loaded Spotify again (the browser dropped the setting): marked again.
    markSpotifyTab(sender('doc-2'));
    expect(setPopup()).toHaveBeenCalledTimes(2);
  });

  it('gets it every time where the browser doesn\'t tell pages apart', () => {
    const sender = { tab: { id: 42, url: 'https://open.spotify.com/' } } as never;
    markSpotifyTab(sender);
    markSpotifyTab(sender);
    expect(setPopup()).toHaveBeenCalledTimes(2);
  });

  it('is the only kind of sender marked: not the popup, not another page', () => {
    markSpotifyTab({} as never); // the popup: no tab
    markSpotifyTab({ tab: { id: 43, url: 'https://example.com/' } } as never);
    expect(setPopup()).not.toHaveBeenCalled();
  });
});
