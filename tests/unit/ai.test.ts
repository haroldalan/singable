// AI translations: the background client and how the line store shows them over Google's.
// Lines here are made up, never a song's lyrics.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeStorage } from '../helpers/chrome';
import { UNSERVED_TTL, aiLookup, aiServes, aiTranslate, resetAiPause } from '../../src/background/text/ai';
import { fingerprint } from '../../src/shared/fingerprint';
import { cacheClear } from '../../src/background/cache';
import { LOOKUP_WAIT_MS, LineStore, type AiLookup, type AiProcessor, type Processor } from '../../src/content/lineStore';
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
    expect(r).toEqual({ translated: ['I am a song', null, 'You are my dream'], gaps: 0 });
    expect(s.calls[0]).toEqual({ url: `${SERVER}/v1/translate`, body: { v: 1, target: 'en', language: 'ta', lines } });
    // The second time, from this device's cache.
    expect(await aiTranslate({ lines, target: 'en', language: 'ta' }, { server: SERVER, fetch: s.fetch })).toEqual(r);
    expect(s.f).toHaveBeenCalledTimes(1);
  });

  it('doesn\'t take the line\'s own words spelled in the other script for a translation: Google\'s fills that line', async () => {
    // A Tamil refrain given back letter for letter in Devanagari (a real song, 2026-11-23), a
    // lullaby's syllables (rightly the same in any language), and a line really translated.
    const tamil = ['கண்ணான கண்ணே, கண்ணான கண்ணே', 'ஆராரிராரோ-ராரோ-ராரோ, ஆராரிராரோ', 'என்மீது சாய வா'];
    const s = server(200, { translations: ['कन्नान कन्ने, कन्नान कन्ने', 'आरारिरारो-रारो-रारो, आरारिरारो', 'मेरी ओर झुक कर आ'] });
    expect(await aiTranslate({ lines: tamil, target: 'hi', language: 'ta' }, { server: SERVER, fetch: s.fetch }))
      .toEqual({ translated: [null, null, 'मेरी ओर झुक कर आ'], gaps: 2 });
    // The same line translated, in the wrong sense or the right one, is a translation: not this check's to judge.
    const t = server(200, { translations: ['आँखों के तारे, आँखों के तारे', 'आरारिरारो', 'मुझ पर झुक जा'] });
    expect(await aiTranslate({ lines: ['கண்ணான கண்ணே, கண்ணான கண்ணே', 'ஆரா', 'என்மீது சாய வா'], target: 'hi', language: 'ta' }, { server: SERVER, fetch: t.fetch }))
      .toMatchObject({ translated: ['आँखों के तारे, आँखों के तारे', expect.anything(), 'मुझ पर झुक जा'] });
    // Into English: a romanization is no translation either.
    const e = server(200, { translations: ['Kannaana kanne, kannaana kanne', 'Come, lean on me'] });
    expect(await aiTranslate({ lines: ['கண்ணான கண்ணே, கண்ணான கண்ணே', 'என்மீது சாய வா'], target: 'en', language: 'ta' }, { server: SERVER, fetch: e.fetch }))
      .toEqual({ translated: [null, 'Come, lean on me'], gaps: 1 });
  });

  it("doesn't ask about a Mandarin song for a listener who reads Chinese, whose answer would only reword it", async () => {
    // Made-up lines. Asked, the AI kept them, the server refused that, and its second try
    // reworded the lyrics (a real song, 2026-12-11).
    const mandarin = ['我在夜里想你', '风吹过这座城市', '我们一起走吧'];
    const s = server(200, { translations: ['x', 'y', 'z'] });
    for (const target of ['zh-CN', 'zh-TW']) {
      for (const language of ['zh', 'zh-Hans', null]) {
        expect(await aiTranslate({ lines: mandarin, target, language }, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'same' });
        expect(await aiLookup({ lines: mandarin, target, language }, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'same' });
      }
    }
    expect(s.f).not.toHaveBeenCalled();
    // Into another language, a Cantonese song, a song with English verses: asked as before.
    const ok = server(200, { translations: ['a', 'b', 'c'] });
    await aiTranslate({ lines: mandarin, target: 'ko', language: 'zh' }, { server: SERVER, fetch: ok.fetch });
    await aiTranslate({ lines: ['我哋一齊行', '佢唔係你', '風吹過呢個城市'], target: 'zh-TW', language: 'yue' }, { server: SERVER, fetch: ok.fetch });
    await aiTranslate({ lines: ['我在夜里想你', 'I miss you every night', 'Hold me close tonight'], target: 'zh-CN', language: 'zh' }, { server: SERVER, fetch: ok.fetch });
    expect(ok.f).toHaveBeenCalledTimes(3);
  });

  it('asks nothing without a server', async () => {
    const s = server(200, {});
    expect(await aiTranslate({ lines, target: 'en' }, { server: '', fetch: s.fetch })).toEqual({ unavailable: 'off' });
    expect(s.f).not.toHaveBeenCalled();
  });

  it('asks for any language: which ones are translated into is the server\'s to say', async () => {
    const s = server(200, { translations: ['je suis une chanson', 'bonjour mon ami', 'tu es mon rêve'] });
    const r = await aiTranslate({ lines, target: 'fr', language: 'ta' }, { server: SERVER, fetch: s.fetch });
    expect(r).toEqual({ translated: ['Je suis une chanson', 'Bonjour mon ami', 'Tu es mon rêve'], gaps: 0 });
    expect(s.calls[0]!.body.target).toBe('fr');
  });

  it('remembers a language the server doesn\'t translate into, for that language and for a day', async () => {
    const no = server(422, { error: 'target language not served' });
    const o = { server: SERVER, fetch: no.fetch };
    expect(await aiServes('fr')).toBe(true); // not known otherwise: asked
    expect(await aiTranslate({ lines, target: 'fr', language: 'ta' }, o)).toEqual({ unavailable: 'unsupported' });
    expect(await aiServes('fr')).toBe(false);
    // Not asked again: not for this song, not for another, not by a lookup.
    expect(await aiTranslate({ lines, target: 'fr', language: 'ta' }, o)).toEqual({ unavailable: 'unsupported' });
    expect(await aiTranslate({ lines: ['innoru paadal'], target: 'fr', language: 'ta' }, o)).toEqual({ unavailable: 'unsupported' });
    expect(await aiLookup({ lines, target: 'fr', language: 'ta' }, o)).toEqual({ unavailable: 'unsupported' });
    expect(no.f).toHaveBeenCalledTimes(1);
    // Another language is asked about as usual, and the server isn't taken for failing.
    const yes = server(200, { translations: ['i am a song', 'Hello my friend', 'You are my dream'] });
    expect(await aiTranslate({ lines, target: 'en', language: 'ta' }, { server: SERVER, fetch: yes.fetch })).toMatchObject({ translated: expect.any(Array) });
    // A day on, the language is asked about again: the server may translate into it by now.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + UNSERVED_TTL + 1);
      const fr = server(200, { translations: ['je suis une chanson', 'bonjour mon ami', 'tu es mon rêve'] });
      expect(await aiTranslate({ lines, target: 'fr', language: 'ta' }, { server: SERVER, fetch: fr.fetch })).toMatchObject({ translated: expect.any(Array) });
      expect(await aiServes('fr')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds off as long as the server says when it is busy or out of budget', async () => {
    const s = server(429, { error: 'daily budget used' }, { 'retry-after': '3600' });
    expect(await aiTranslate({ lines, target: 'en' }, { server: SERVER, fetch: s.fetch })).toMatchObject({ unavailable: 'paused' });
    expect(await aiTranslate({ lines: ['innoru paadal'], target: 'en' }, { server: SERVER, fetch: s.fetch })).toMatchObject({ unavailable: 'paused' });
    expect(s.f).toHaveBeenCalledTimes(1);
  });

  it('takes a song the AI couldn\'t translate (409) as that song\'s own: no pause, not asked again', async () => {
    const s = server(409, { error: 'the AI could not translate this song' });
    const o = { server: SERVER, fetch: s.fetch };
    expect(await aiTranslate({ lines, target: 'ko', language: 'zh' }, o)).toMatchObject({ unavailable: 'refused' });
    expect(await aiTranslate({ lines, target: 'ko', language: 'zh' }, o)).toMatchObject({ unavailable: 'refused' });
    expect(await aiLookup({ lines, target: 'ko', language: 'zh' }, o)).toMatchObject({ unavailable: 'refused' });
    expect(s.f).toHaveBeenCalledTimes(1);
    // The next song is asked about as usual: the server isn't taken for failing.
    const ok = server(200, { translations: ['다른 노래'] });
    expect(await aiTranslate({ lines: ['innoru paadal'], target: 'ko', language: 'ta' }, { server: SERVER, fetch: ok.fetch })).toMatchObject({ translated: expect.any(Array) });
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
    expect(await aiTranslate({ lines: ['quiero bailar contigo', 'ven aqui'], target: 'en', language: null }, { server: SERVER, fetch: s2.fetch })).toEqual({ translated: ['I want to dance with you', 'Come here'], gaps: 0 });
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

  it('arriving mid-song, leaves the lines sung, the one being sung and the next in Google\'s words', async () => {
    const five = ['onru', 'irandu', 'moonru', 'naangu', 'aindhu'];
    let answer!: (v: { translated: (string | null)[] | null }) => void;
    const ai = vi.fn<AiProcessor>(() => new Promise((r) => { answer = r; }));
    const store = new LineStore(google, settings(), ai);
    const song = store.addSong(five, 'ta');
    store.touch(song, true);
    await flush();
    store.playing(song, 1); // the second line is being sung
    answer({ translated: five.map((l) => `ai(${l})`) });
    await flush();
    const shown = () => five.map((l) => store.resolve(song, l)!.info.translated!.en);
    expect(shown()).toEqual(['g(onru)', 'g(irandu)', 'g(moonru)', 'ai(naangu)', 'ai(aindhu)']);
    // Singing on changes nothing already shown.
    store.playing(song, 3);
    expect(shown()).toEqual(['g(onru)', 'g(irandu)', 'g(moonru)', 'ai(naangu)', 'ai(aindhu)']);
    // Played again from the start: the lines ahead take the AI's.
    store.playing(song, 0);
    expect(shown()).toEqual(['g(onru)', 'g(irandu)', 'ai(moonru)', 'ai(naangu)', 'ai(aindhu)']);
    // Another song shown: this one has the AI's throughout when it comes back.
    store.playing(store.addSong(['vera paadal'], 'ta'), null);
    expect(shown()).toEqual(five.map((l) => `ai(${l})`));
  });

  it('arriving mid-song in the mini player, leaves its sung lines alone while the main window shows no lyrics', async () => {
    const five = ['onru', 'irandu', 'moonru', 'naangu', 'aindhu'];
    let answer!: (v: { translated: (string | null)[] | null }) => void;
    const ai = vi.fn<AiProcessor>(() => new Promise((r) => { answer = r; }));
    const store = new LineStore(google, settings(), ai);
    const song = store.addSong(five, 'ta');
    store.touch(song, true);
    await flush();
    // Two views of one store: the mini player's shows the song, line 2 being sung; the main
    // window's, its lyrics closed, shows none. Their passes interleave.
    store.playing(song, 1);
    store.playing(null, null);
    answer({ translated: five.map((l) => `ai(${l})`) });
    await flush();
    store.playing(null, null);
    store.playing(song, 1);
    store.playing(null, null);
    expect(five.map((l) => store.resolve(song, l)!.info.translated!.en)).toEqual(['g(onru)', 'g(irandu)', 'g(moonru)', 'ai(naangu)', 'ai(aindhu)']);
  });

  it('arriving before anything is sung, or before Google\'s, shows the AI\'s throughout', async () => {
    let answer!: (v: { translated: (string | null)[] | null }) => void;
    const ai = vi.fn<AiProcessor>(() => new Promise((r) => { answer = r; }));
    const store = new LineStore(google, settings(), ai);
    const song = store.addSong(lines, 'ta');
    store.touch(song, true);
    await flush();
    store.playing(song, null); // the lyrics are open, nothing sung yet
    answer({ translated: lines.map((l) => `ai(${l})`) });
    await flush();
    expect(lines.map((l) => store.resolve(song, l)!.info.translated!.en)).toEqual(lines.map((l) => `ai(${l})`));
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
      expect(await aiTranslate(req, o)).toEqual({ translated: ['It is raining'], gaps: 0 });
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

// Asked when a song's lyrics load: does the server already have it? By fingerprint, never the lines.
describe('the lookup by fingerprint', () => {
  beforeEach(async () => {
    installChromeStorage();
    await cacheClear();
    resetAiPause();
  });
  const song = ['naan oru paadal', 'நான் ஒரு பாடல்', 'hello my friend'];
  const FP = '9c69693bfc6b8fabceb5a17cd1f62bc0a46ba501c122590eb77ca60f1348a1ba';
  /** A server answering lookups with `translations`, and translation requests with `posted`. */
  function fake(translations: unknown, opts: { status?: number; posted?: unknown } = {}) {
    const calls: { url: string; method: string; body: unknown; credentials: unknown; cache?: unknown }[] = [];
    const f = (async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ url, method, body: init.body ?? null, credentials: init.credentials, ...(init.cache ? { cache: init.cache } : {}) });
      if (method === 'POST') return new Response(JSON.stringify({ translations: opts.posted ?? [] }));
      return new Response(JSON.stringify({ translations }), { status: opts.status ?? 200 });
    }) as unknown as typeof fetch;
    return { fetch: f, calls };
  }
  const req = { lines: song, target: 'en', language: 'ta' };

  it('is the fingerprint the server computes (server/test/core.test.ts has this vector too), however the lines are spaced', async () => {
    expect(await fingerprint(song)).toBe(FP);
    expect(await fingerprint(['  naan  oru paadal ', 'நான் ஒரு\tபாடல்', 'hello my friend'])).toBe(FP);
    expect(await fingerprint([...song, 'one more'])).not.toBe(FP);
  });

  it('asks by fingerprint, sending no lines, and keeps the answer on this device', async () => {
    const s = fake(['I am a song', 'I am a song', 'Hello my friend']);
    const r = await aiLookup(req, { server: SERVER, fetch: s.fetch });
    expect(r).toEqual({ translated: ['I am a song', 'I am a song', null], gaps: 0 });
    expect(s.calls).toEqual([{ url: `${SERVER}/v1/translation/en/${FP}`, method: 'GET', body: null, credentials: 'omit', cache: 'no-store' }]);
    // Again, and when the lyrics open: from this device, nothing asked.
    expect(await aiLookup(req, { server: SERVER, fetch: s.fetch })).toEqual(r);
    expect(await aiTranslate(req, { server: SERVER, fetch: s.fetch })).toEqual(r);
    expect(s.calls).toHaveLength(1);
  });

  it('remembers "not translated yet" so replays don\'t ask again; opening the lyrics still asks for the translation', async () => {
    const s = fake(null, { posted: ['I am a song', 'I am a song', 'Hello my friend'] });
    expect(await aiLookup(req, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'untranslated' });
    expect(await aiLookup(req, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'untranslated' });
    expect(s.calls.map((c) => c.method)).toEqual(['GET']);
    expect(await aiTranslate(req, { server: SERVER, fetch: s.fetch })).toMatchObject({ translated: ['I am a song', 'I am a song', null] });
    expect(s.calls.map((c) => c.method)).toEqual(['GET', 'POST']);
    // And from then on the lookup has it too.
    expect(await aiLookup(req, { server: SERVER, fetch: s.fetch })).toMatchObject({ translated: expect.any(Array) });
    expect(s.calls).toHaveLength(2);
  });

  it('counts the lines the AI gave nothing for: not a line it kept as it is, nor one without words', async () => {
    const lines = ['naan oru paadal', 'hello my friend', '♪', 'nee en kanavu'];
    const s = fake(['I am a song', 'Hello my friend', null, null]);
    expect(await aiLookup({ lines, target: 'en', language: 'ta' }, { server: SERVER, fetch: s.fetch })).toEqual({ translated: ['I am a song', null, null, null], gaps: 1 });
  });

  it('asks nothing when the song needs no AI translation', async () => {
    const s = fake(['x']);
    expect(await aiLookup(req, { server: '', fetch: s.fetch })).toEqual({ unavailable: 'off' });
    expect(await aiLookup({ lines: ['hello my friend', 'i love you baby'], target: 'en', language: 'en' }, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'same' });
    expect(s.calls).toHaveLength(0);
  });

  it('learns from a lookup, too, that the server doesn\'t translate into a language', async () => {
    const s = fake(null, { status: 422 });
    expect(await aiLookup({ ...req, target: 'fr' }, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'unsupported' });
    expect(await aiTranslate({ ...req, target: 'fr' }, { server: SERVER, fetch: s.fetch })).toEqual({ unavailable: 'unsupported' });
    expect(s.calls.map((c) => c.method)).toEqual(['GET']);
    // The same song into a language it does translate into is still looked up.
    expect(await aiLookup(req, { server: SERVER, fetch: fake(null).fetch })).toEqual({ unavailable: 'untranslated' });
  });

  it('holds off while the server is failing, and doesn\'t keep asking a server that doesn\'t know the question', async () => {
    const down = fake(null, { status: 503 });
    expect(await aiLookup(req, { server: SERVER, fetch: down.fetch })).toMatchObject({ unavailable: 'paused' });
    expect(await aiLookup({ ...req, lines: ['innoru paadal'] }, { server: SERVER, fetch: down.fetch })).toMatchObject({ unavailable: 'paused' });
    expect(down.calls).toHaveLength(1);
    resetAiPause();
    installChromeStorage();
    await cacheClear();
    const old = fake(undefined, { status: 404 });
    expect(await aiLookup(req, { server: SERVER, fetch: old.fetch })).toMatchObject({ unavailable: 'failed' });
    expect(await aiLookup(req, { server: SERVER, fetch: old.fetch })).toMatchObject({ unavailable: 'untranslated' });
    expect(old.calls).toHaveLength(1);
  });
});

describe('a song the server already has', () => {
  const settings = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, mode: 'translated', ...p });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  /** Google, recording what it was asked for. */
  function googleSpy() {
    const asked: { romanize: boolean; translateTo: string | null }[] = [];
    const process: Processor = async (r) => {
      asked.push({ romanize: r.romanize, translateTo: r.translateTo });
      return { script: 'Taml', romanized: r.romanize ? r.lines.map((l) => `r(${l})`) : null, translated: r.translateTo ? r.lines.map((l) => `g(${l})`) : null };
    };
    return { process, asked };
  }
  const has = (translated: (string | null)[], gaps = 0): AiLookup => vi.fn(async () => ({ translated, gaps }));
  const none: AiLookup = async () => ({ translated: null });
  const AI = ['I am a song', 'Hello there friend', 'You are my dream'];

  it('needs no translation from Google: only its romanization is asked for, and nothing is sent when the lyrics open', async () => {
    const g = googleSpy();
    const lookup = has(AI);
    const ai = vi.fn<AiProcessor>(async () => ({ translated: null }));
    const store = new LineStore(g.process, settings(), ai, lookup);
    const song = store.addSong(lines, 'ta');
    await flush();
    await flush();
    expect(lookup).toHaveBeenCalledWith({ lines, language: 'ta', target: 'en' });
    expect(g.asked).toEqual([{ romanize: true, translateTo: null }]);
    expect(store.resolve(song, lines[0])!.info).toMatchObject({ romanized: 'r(naan oru paadal)', translated: { en: 'I am a song' } });
    expect(store.status(song).pending).toBe(false);
    // On screen, pass after pass: the server isn't asked again, in either way.
    for (let i = 0; i < 5; i++) store.touch(song, true);
    await flush();
    expect(ai).not.toHaveBeenCalled();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(g.asked).toHaveLength(1);
  });

  it('is translated by Google as before when the server doesn\'t have it, and asked for when its lyrics open', async () => {
    const g = googleSpy();
    const ai = vi.fn<AiProcessor>(async () => ({ translated: AI, gaps: 0 }));
    const store = new LineStore(g.process, settings(), ai, none);
    const song = store.addSong(lines, 'ta');
    await flush();
    await flush();
    expect(g.asked).toEqual([{ romanize: true, translateTo: 'en' }]);
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('g(naan oru paadal)');
    expect(ai).not.toHaveBeenCalled(); // fetched ahead, not on screen: its lines aren't sent
    store.touch(song, true);
    await flush();
    expect(ai).toHaveBeenCalledTimes(1);
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');
  });

  it('still gets Google\'s translation when the AI left lines without one, to fill them', async () => {
    const g = googleSpy();
    const store = new LineStore(g.process, settings(), null, has(['I am a song', null, 'You are my dream'], 1));
    const song = store.addSong(lines, 'ta');
    await flush();
    await flush();
    expect(g.asked).toEqual([{ romanize: true, translateTo: 'en' }]);
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');
    expect(store.resolve(song, lines[1])!.info.translated!.en).toBe('g(hello my friend)');
  });

  it('still gets Google\'s translation in Korean and Japanese, where the AI\'s is checked against it', async () => {
    for (const [language, song] of [['ko', ['사랑해 너를', '오늘도 내일도']], ['ja', ['君を愛してる', 'ずっとそばにいて']]] as const) {
      const g = googleSpy();
      const store = new LineStore(g.process, settings(), null, has(['I love you', 'Today and tomorrow']));
      store.addSong([...song], language);
      await flush();
      await flush();
      expect(g.asked, language).toEqual([{ romanize: true, translateTo: 'en' }]);
    }
  });

  it('gets Google\'s translation after all when AI translations are switched off', async () => {
    const g = googleSpy();
    const store = new LineStore(g.process, settings(), null, has(AI));
    const song = store.addSong(lines, 'ta');
    await flush();
    await flush();
    expect(g.asked.map((a) => a.translateTo)).toEqual([null]);
    store.setSettings(settings({ aiTranslations: false }));
    await flush();
    expect(g.asked.map((a) => a.translateTo)).toEqual([null, 'en']);
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('g(naan oru paadal)');
    // And back on: the AI's again at once, nothing asked.
    store.setSettings(settings());
    expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');
    expect(g.asked).toHaveLength(2);
  });

  it('doesn\'t hold Google up for a slow server, and takes the server\'s answer when it comes', async () => {
    vi.useFakeTimers();
    try {
      const g = googleSpy();
      let answer!: (v: { translated: (string | null)[]; gaps: number }) => void;
      const slow: AiLookup = () => new Promise((r) => { answer = r; });
      const store = new LineStore(g.process, settings(), null, slow);
      const song = store.addSong(lines, 'ta');
      await vi.advanceTimersByTimeAsync(LOOKUP_WAIT_MS - 50);
      expect(g.asked).toHaveLength(0); // waiting for the server, briefly
      await vi.advanceTimersByTimeAsync(100);
      expect(g.asked).toEqual([{ romanize: true, translateTo: 'en' }]);
      expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('g(naan oru paadal)');
      answer({ translated: AI, gaps: 0 });
      await vi.advanceTimersByTimeAsync(10);
      expect(store.resolve(song, lines[0])!.info.translated!.en).toBe('I am a song');
      expect(g.asked).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('isn\'t looked up when no translation is shown, or with AI translations off', async () => {
    const lookup = has(AI);
    for (const st of [new LineStore(googleSpy().process, settings({ mode: 'romanized' }), null, lookup), new LineStore(googleSpy().process, settings({ aiTranslations: false }), null, lookup)]) st.addSong(lines, 'ta');
    await flush();
    expect(lookup).not.toHaveBeenCalled();
  });
});
