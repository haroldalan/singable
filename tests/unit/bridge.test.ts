// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bridge, type BridgeHandlers } from '../../src/content/bridge';
import { TAG } from '../../src/page/channel';

const config = { spotifyOnly: [] as string[] };
const meta = { id: '33BdipYlRY2WBvIBNk4Wmn', name: 'まどろみ', artists: ['Naoko Gushima'], album: 'Best', durationMs: 250040, languages: ['ja'], hasLyrics: false };
const flush = () => new Promise((r) => setTimeout(r, 0));
const bridges: Bridge[] = [];

function setup(over: Partial<BridgeHandlers> = {}) {
  const sent: any[] = [];
  vi.spyOn(window, 'postMessage').mockImplementation((m: any) => { sent.push(m); });
  const h: BridgeHandlers = {
    findLyrics: vi.fn(async () => ({ lines: [{ startMs: 0, text: 'a' }], synced: false, source: 'LRCLIB' })),
    restoreNative: vi.fn(async () => null),
    onMeta: vi.fn(),
    onLyrics: vi.fn(),
    onMissing: vi.fn(),
    onError: vi.fn(),
    ...over,
  };
  const bridge = new Bridge(h, config);
  bridges.push(bridge);
  const fromPage = (data: unknown, source: unknown = window) =>
    window.dispatchEvent(new MessageEvent('message', { data, source: source as Window }));
  return { h, sent, bridge, fromPage };
}

afterEach(() => {
  for (const b of bridges.splice(0)) b.dispose();
  vi.restoreAllMocks();
});

describe('content bridge', () => {
  it('announces itself, and answers the page script\'s hello', () => {
    const { sent, fromPage } = setup();
    expect(sent[0]).toMatchObject({ tag: TAG, dir: 'down', kind: 'ready', data: config });
    fromPage({ tag: TAG, dir: 'up', kind: 'hello' });
    expect(sent[1]).toMatchObject({ kind: 'ready' });
  });

  it('passes reports on', () => {
    const { h, fromPage } = setup();
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'meta', data: meta });
    const lyrics = { id: meta.id, lines: ['a'], language: 'ko', source: 'spotify', kind: 'spotify' };
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'lyrics', data: lyrics });
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'missing', data: { id: meta.id, found: false } });
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'error', data: 'boom' });
    expect(h.onMeta).toHaveBeenCalledWith(meta);
    expect(h.onLyrics).toHaveBeenCalledWith(lyrics);
    expect(h.onMissing).toHaveBeenCalledWith({ id: meta.id, found: false });
    expect(h.onError).toHaveBeenCalledWith('boom');
  });

  it('takes lyrics from a page script older than 4.0 (no kind) as Spotify\'s own', () => {
    const { h, fromPage } = setup();
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'lyrics', data: { id: meta.id, lines: ['a'], language: null, source: 'spotify' } });
    expect(h.onLyrics).toHaveBeenCalledWith({ id: meta.id, lines: ['a'], language: null, source: 'spotify', kind: 'spotify' });
  });

  it('drops every report that is not well-formed and bounded, lyrics included', () => {
    // Lyrics reports were passed on unchecked until 2026-11-17: their lines go on to Google and the translation server.
    const { h, fromPage } = setup();
    const lyrics = { id: meta.id, lines: ['a'], language: 'ko', source: 'spotify', kind: 'spotify' };
    for (const bad of [
      { id: 'x', lines: ['a'] },
      { ...lyrics, id: '../../etc' },
      { ...lyrics, lines: 'a' },
      { ...lyrics, lines: ['x'.repeat(1001)] },
      { ...lyrics, lines: Array.from({ length: 2001 }, () => 'a') },
      { ...lyrics, language: 5 },
      { ...lyrics, kind: 'made-up' },
      null,
    ]) fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'lyrics', data: bad });
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'missing', data: { id: 'x', found: true } });
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'error', data: { not: 'text' } });
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'constructor', data: {} });
    expect(h.onLyrics).not.toHaveBeenCalled();
    expect(h.onMissing).not.toHaveBeenCalled();
    expect(h.onError).not.toHaveBeenCalled();
  });

  it('tells the content script the page script is there, before any song', () => {
    const onAlive = vi.fn();
    const { fromPage } = setup({ onAlive });
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'alive', data: null });
    expect(onAlive).toHaveBeenCalledTimes(1);
  });

  it('answers calls by id, with null when the handler fails', async () => {
    const { sent, fromPage } = setup({ restoreNative: vi.fn(async () => { throw new Error('down'); }) });
    fromPage({ tag: TAG, dir: 'up', kind: 'call', id: 7, type: 'findLyrics', data: meta });
    fromPage({ tag: TAG, dir: 'up', kind: 'call', id: 8, type: 'restoreNative', data: { meta, lines: ['a'], times: [0], synced: true } });
    await flush();
    expect(sent.find((m) => m.id === 7)).toMatchObject({ kind: 'reply', data: { source: 'LRCLIB' } });
    expect(sent.find((m) => m.id === 8)).toMatchObject({ kind: 'reply', data: null });
  });

  it('ignores messages from other windows, other tags, or its own direction', async () => {
    const { h, fromPage } = setup();
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'meta', data: {} }, null);
    fromPage({ tag: 'someone-else', dir: 'up', kind: 'event', type: 'meta', data: {} });
    fromPage({ tag: TAG, dir: 'down', kind: 'reply', id: 1, data: {} });
    fromPage({ tag: TAG, dir: 'up', kind: 'call', id: 9, type: 'unknownMethod', data: {} });
    await flush();
    expect(h.onMeta).not.toHaveBeenCalled();
    expect(h.findLyrics).not.toHaveBeenCalled();
  });

  it('refuses malformed requests from the page, answering null', async () => {
    const { h, sent, fromPage } = setup();
    fromPage({ tag: TAG, dir: 'up', kind: 'call', id: 11, type: 'findLyrics', data: { ...meta, id: '../../etc' } });
    fromPage({ tag: TAG, dir: 'up', kind: 'call', id: 12, type: 'findLyrics', data: { ...meta, name: 'x'.repeat(10_000) } });
    fromPage({ tag: TAG, dir: 'up', kind: 'call', id: 13, type: 'restoreNative', data: { meta, lines: ['a'], times: [], synced: true } });
    fromPage({ tag: TAG, dir: 'up', kind: 'event', type: 'meta', data: { id: 'x' } });
    await flush();
    expect(h.findLyrics).not.toHaveBeenCalled();
    expect(h.restoreNative).not.toHaveBeenCalled();
    expect(h.onMeta).not.toHaveBeenCalled();
    expect(sent.filter((m) => m.kind === 'reply').map((m) => m.data)).toEqual([null, null, null]);
  });

  it('sends new settings to the page', () => {
    const { sent, bridge } = setup();
    bridge.setConfig({ ...config, spotifyOnly: ['x'] });
    expect(sent.at(-1)).toMatchObject({ kind: 'config', data: { spotifyOnly: ['x'] } });
  });
});
