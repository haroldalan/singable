// AI translations: the background client and how the line store shows them over Google's.
// Lines here are made up, never a song's lyrics.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeStorage } from '../helpers/chrome';
import { aiTranslate, resetAiPause } from '../../src/background/text/ai';
import { cacheClear } from '../../src/background/cache';
import { LineStore, type AiProcessor, type Processor } from '../../src/content/lineStore';
import { settingsFrom } from '../../src/shared/settings';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/types';

const SERVER = 'https://translate.example';
const lines = ['naan oru paadal', 'hello my friend', 'nee en kanavu'];

function server(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; body: any }[] = [];
  const f = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(init.body as string) });
    return new Response(JSON.stringify(body), { status, headers });
  });
  return { fetch: f as unknown as typeof fetch, calls, f };
}

describe('the AI client', () => {
  beforeEach(async () => {
    installChromeStorage();
    await cacheClear(); // its in-memory layer outlives the storage of the test before
    resetAiPause();
  });

  it('asks the server, keeps lines it left as they were empty, and caches the song', async () => {
    const s = server(200, { translations: ['i am a song', 'Hello my friend', 'You are my dream'], cached: false });
    const r = await aiTranslate({ lines, target: 'en', language: 'ta' }, { server: SERVER, fetch: s.fetch });
    expect(r).toEqual({ translated: ['I am a song', null, 'You are my dream'] });
    expect(s.calls[0]).toEqual({ url: `${SERVER}/v1/translate`, body: { v: 1, target: 'en', language: 'ta', lines } });
    // The second time, from this device's cache.
    expect(await aiTranslate({ lines, target: 'en', language: 'ta' }, { server: SERVER, fetch: s.fetch })).toEqual(r);
    expect(s.f).toHaveBeenCalledTimes(1);
  });

  it('asks nothing without a server or for a language it doesn\'t translate into', async () => {
    const s = server(200, {});
    expect(await aiTranslate({ lines, target: 'en' }, { server: '', fetch: s.fetch })).toEqual({ unavailable: 'off' });
    expect(await aiTranslate({ lines, target: 'fr' }, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'unsupported' });
    expect(s.f).not.toHaveBeenCalled();
  });

  it('holds off as long as the server says when it is busy or out of budget', async () => {
    const s = server(429, { error: 'daily budget used' }, { 'retry-after': '3600' });
    expect(await aiTranslate({ lines, target: 'en' }, { server: SERVER, fetch: s.fetch })).toMatchObject({ unavailable: 'paused' });
    expect(await aiTranslate({ lines: ['innoru paadal'], target: 'en' }, { server: SERVER, fetch: s.fetch })).toMatchObject({ unavailable: 'paused' });
    expect(s.f).toHaveBeenCalledTimes(1);
  });

  it('remembers a song the server refuses, for that song only', async () => {
    const s = server(413, { error: 'too many lines' });
    expect(await aiTranslate({ lines, target: 'en' }, { server: SERVER, fetch: s.fetch })).toMatchObject({ unavailable: 'refused' });
    expect(await aiTranslate({ lines, target: 'en' }, { server: SERVER, fetch: s.fetch })).toMatchObject({ unavailable: 'refused' });
    expect(s.f).toHaveBeenCalledTimes(1);
    await aiTranslate({ lines: ['innoru paadal'], target: 'en' }, { server: SERVER, fetch: s.fetch });
    expect(s.f).toHaveBeenCalledTimes(2);
  });

  it('asks nothing for a song already in English, by its language or, without one, by its words', async () => {
    const s1 = server(200, {});
    expect(await aiTranslate({ lines: ['hello my friend', 'i love you baby'], target: 'en', language: 'en' }, { server: SERVER, fetch: s1.fetch })).toEqual({ unavailable: 'same' });
    expect(await aiTranslate({ lines: ['hello my friend', 'i love you baby'], target: 'en', language: null }, { server: SERVER, fetch: s1.fetch })).toEqual({ unavailable: 'same' });
    expect(s1.f).not.toHaveBeenCalled();
    // Latin script but not English (Spanish, romanized Hindi): asked.
    const s2 = server(200, { translations: ['I want to dance with you', 'Come here'] });
    expect(await aiTranslate({ lines: ['quiero bailar contigo', 'ven aqui'], target: 'en', language: null }, { server: SERVER, fetch: s2.fetch })).toEqual({ translated: ['I want to dance with you', 'Come here'] });
  });

  it('ignores an answer that isn\'t line for line', async () => {
    const s = server(200, { translations: ['one'] });
    expect(await aiTranslate({ lines, target: 'en' }, { server: SERVER, fetch: s.fetch })).toMatchObject({ unavailable: 'failed' });
  });
});

describe('AI translations on screen', () => {
  const settings = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, mode: 'translated', ...p });
  const google: Processor = async (req) => ({
    script: 'Taml',
    romanized: req.romanize ? req.lines.map((l) => `r(${l})`) : null,
    translated: req.translateTo ? req.lines.map((l) => `g(${l})`) : null,
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('shows Google\'s translation first, then the AI\'s, line by line where it has one', async () => {
    let answer!: (v: { translated: (string | null)[] | null }) => void;
    const ai = vi.fn<AiProcessor>(() => new Promise((r) => { answer = r; }));
    const store = new LineStore(google, settings(), ai);
    const song = store.addSong(lines, 'ta');
    store.touch(song, true); // on screen
    await flush();
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('g(naan oru paadal)');
    expect(ai).toHaveBeenCalledWith({ lines, language: 'ta', target: 'en' });
    answer({ translated: ['I am a song', null, 'You are my dream'] });
    await flush();
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');
    expect(store.resolve(song, lines[1])!.info.translated!.en).toBe('g(hello my friend)');
    // Switched off: Google's again at once, with nothing asked.
    store.setSettings(settings({ aiTranslations: false }));
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('g(naan oru paadal)');
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it('doesn\'t ask the AI with the switch off, or when no translation is shown', async () => {
    const ai = vi.fn<AiProcessor>(async () => ({ translated: null }));
    for (const st of [new LineStore(google, settings({ aiTranslations: false }), ai), new LineStore(google, settings({ mode: 'romanized' }), ai)]) {
      st.touch(st.addSong(lines, 'ta'), true);
    }
    await flush();
    expect(ai).not.toHaveBeenCalled();
  });

  it('asks the AI alongside Google, and shows its translation even when it comes first', async () => {
    let release!: () => void;
    const slowGoogle: Processor = (req) => new Promise((r) => { release = () => r({ script: 'Taml', romanized: req.lines.map((l) => `r(${l})`), translated: req.lines.map((l) => `g(${l})`) }); });
    const ai = vi.fn<AiProcessor>(async () => ({ translated: ['I am a song', null, 'You are my dream'] }));
    const store = new LineStore(slowGoogle, settings(), ai);
    const song = store.addSong(lines, 'ta');
    store.touch(song, true); // on screen
    expect(ai).toHaveBeenCalledTimes(1); // before Google has answered
    await flush();
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');
    release();
    await flush();
    // Google's answer doesn't push the AI's aside; it fills the line the AI left.
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');
    expect(store.resolve(song, lines[1])!.info.translated!.en).toBe('g(hello my friend)');
  });

  it('asks again later only when the server was busy, not when the song needs no AI', async () => {
    const answers = [{ translated: null, retry: true }, { translated: ['I am a song', null, 'You are my dream'] }];
    const ai = vi.fn<AiProcessor>(async () => answers.shift()!);
    const store = new LineStore(google, settings(), ai);
    const song = store.addSong(lines, 'ta');
    store.touch(song, true); // on screen
    await flush();
    expect(song.aiState.en).toBe('failed');
    store.addSong(lines, 'ta'); // seen again: asked again
    await flush();
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');

    const none = vi.fn<AiProcessor>(async () => ({ translated: null }));
    const other = new LineStore(google, settings(), none);
    const s2 = other.addSong(['oru vari'], 'ta');
    other.touch(s2, true);
    await flush();
    other.addSong(['oru vari'], 'ta');
    await flush();
    expect(s2.aiState.en).toBe('done');
    expect(none).toHaveBeenCalledTimes(1);
  });

  it('asks the AI when Google fails, and shows its translation', async () => {
    const failing: Processor = async (req) => ({ script: 'Taml', romanized: req.lines.map((l) => `r(${l})`), translated: null, translateError: 'Google Translate is rate-limiting this network' });
    const ai = vi.fn<AiProcessor>(async () => ({ translated: ['I am a song', null, 'You are my dream'] }));
    const store = new LineStore(failing, settings(), ai);
    const song = store.addSong(lines, 'ta');
    store.touch(song, true); // on screen
    await flush();
    await flush();
    expect(store.resolve(song, lines[2])!.info.translated!.en).toBe('You are my dream');
    store.stop();
  });

  it('asks only for songs on screen, not ones Spotify fetched ahead of time', async () => {
    const ai = vi.fn<AiProcessor>(async () => ({ translated: ['I am a song', null, 'You are my dream'] }));
    const store = new LineStore(google, settings(), ai);
    const next = store.addSong(lines, 'ta'); // the next song, fetched ahead
    await flush();
    expect(ai).not.toHaveBeenCalled();
    store.touch(next, true); // it plays, and its lyrics show
    await flush();
    expect(ai).toHaveBeenCalledTimes(1);
    expect(store.resolve(next, lines[0])!.info.translated!.en).toBe('I am a song');
  });

  it('is on for everyone, including settings saved before it existed', () => {
    expect(DEFAULT_SETTINGS.aiTranslations).toBe(true);
    expect(settingsFrom({ mode: 'translated' }).aiTranslations).toBe(true);
    expect(settingsFrom({ aiTranslations: false }).aiTranslations).toBe(false);
  });
});

// Made-up lines, never a song's lyrics.
describe('AI lines swapped with their neighbour', () => {
  it('are put back when each matches Google\'s translation of the other line', async () => {
    const { unswap } = await import('../../src/shared/align');
    const google = ['I looked down from the plane window', 'It is like the night lights of a strange city', 'Goodbye'];
    const ai = ['Like the night lights of a city I don\'t know', 'Seen from a plane window', 'Goodbye'];
    expect(unswap(ai, google)).toEqual(['Seen from a plane window', 'Like the night lights of a city I don\'t know', 'Goodbye']);
  });

  it('are left alone when the AI just words a line differently, or the lines repeat', async () => {
    const { unswap } = await import('../../src/shared/align');
    const google = ['The rain is falling', 'I wait for you'];
    expect(unswap(['Rain keeps coming down', 'I am waiting for you'], google)).toEqual(['Rain keeps coming down', 'I am waiting for you']);
    // Two different AI lines over the same sung line twice: never swapped.
    const same = ['I miss you', 'I miss you so much'];
    expect(unswap(same, ['I miss you so much', 'I miss you'], ['x', 'x'])).toEqual(same);
    expect(unswap(['a', 'b'], null)).toEqual(['a', 'b']);
  });

  it('are put back on screen whichever translation arrives first', async () => {
    const lines = ['eka vari', 'deka vari'];
    const google: Processor = async (req) => ({ script: 'Sinh', romanized: null, translated: req.translateTo ? ['I looked down from the plane window', 'It is like the night lights of a strange city'] : null });
    const ai = vi.fn<AiProcessor>(async () => ({ translated: ['Like the night lights of a city I don\'t know', 'Seen from a plane window'] }));
    const store = new LineStore(google, { ...DEFAULT_SETTINGS, mode: 'translated' }, ai);
    const song = store.addSong(lines, 'si');
    store.touch(song, true); // on screen
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('Seen from a plane window');
  });
});

describe('songs waiting in the server\'s backlog', () => {
  beforeEach(async () => {
    installChromeStorage();
    const { cacheClear } = await import('../../src/background/cache');
    await cacheClear();
    resetAiPause();
  });

  it('keep Google\'s translation, and are asked about again on a later play, not sooner than 10 minutes', async () => {
    const { QUEUED_RECHECK_MS } = await import('../../src/background/text/ai');
    let ready = false;
    const f = vi.fn(async () => (ready
      ? new Response(JSON.stringify({ translations: ['It is raining'] }), { status: 200 })
      : new Response(JSON.stringify({ queued: true, position: 3 }), { status: 202 })));
    const o = { server: SERVER, fetch: f as unknown as typeof fetch };
    const req = { lines: ['mazhai peykirathu'], target: 'en', language: 'ta' };
    expect(await aiTranslate(req, o)).toEqual({ unavailable: 'queued' });
    expect(await aiTranslate(req, o)).toEqual({ unavailable: 'queued' });
    expect(f).toHaveBeenCalledTimes(1);
    // Other songs aren't held back.
    ready = true;
    expect(await aiTranslate({ ...req, lines: ['veyil adikkirathu'] }, o)).toMatchObject({ translated: expect.any(Array) });
    // Ten minutes on, the waiting song is asked about again, and is ready.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + QUEUED_RECHECK_MS + 1);
      expect(await aiTranslate(req, o)).toEqual({ translated: ['It is raining'] });
    } finally {
      vi.useRealTimers();
    }
  });

  it('but a translator that failed outright holds off every song for a while', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: 'translator failed' }), { status: 502, headers: { 'retry-after': '120' } }));
    const o = { server: SERVER, fetch: f as unknown as typeof fetch };
    expect(await aiTranslate({ lines, target: 'en', language: 'ta' }, o)).toMatchObject({ unavailable: 'paused' });
    expect(await aiTranslate({ lines: ['mazhai peykirathu'], target: 'en', language: 'ta' }, o)).toMatchObject({ unavailable: 'paused' });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
