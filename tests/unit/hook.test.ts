import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fakePage, json, tick } from '../helpers/fakePage';
import { playingNow } from '../../src/page/hook';

const fixture = (name: string) => JSON.parse(fs.readFileSync(`tests/fixtures/${name}`, 'utf8'));

const NO_LYRICS_ID = '33BdipYlRY2WBvIBNk4Wmn';
const NO_LYRICS_META = `https://spclient.wg.spotify.com/metadata/4/track/647a7f80ed7b47578743b227e6bfb793?market=from_token`;
const HINDI_ID = '0296TIIbB3u904riPYGPJJ';
const HINDI_META = `https://spclient.wg.spotify.com/metadata/4/track/0123456789abcdef0123456789abcdef?market=from_token`;
const lyricsUrl = (id: string) => `https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}/image/https%3A%2F%2Fi.scdn.co%2Fimage%2Fx?format=json&vocalRemoval=false&market=from_token`;

const found = { lines: [{ startMs: 1000, text: 'ずっと' }, { startMs: 4000, text: 'そばで' }], synced: true, source: 'LRCLIB' };

describe('page hook: track metadata', () => {
  it('claims lyrics for a song without them, keeping every other field', async () => {
    const page = fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-no-lyrics.json')) } });
    const body = await (await page.fetch(NO_LYRICS_META)).json();
    expect(body.has_lyrics).toBe(true);
    expect(body.name).toBe('まどろみ');
    expect(body.language_of_performance).toEqual(['ja']);
    await tick();
    expect(page.events.find((e) => e.type === 'meta')?.data).toMatchObject({ id: NO_LYRICS_ID, hasLyrics: false, durationMs: 250040 });
  });

  it('leaves songs with lyrics alone', async () => {
    const page = fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')) } });
    const res = await page.fetch(HINDI_META);
    expect((await res.json()).has_lyrics).toBe(true);
  });

  it('claims nothing for a song the listener sent back to Spotify', async () => {
    const page = fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-no-lyrics.json')) }, config: { spotifyOnly: [NO_LYRICS_ID] } });
    await tick(); // let the content script's settings arrive
    expect((await (await page.fetch(NO_LYRICS_META)).json()).has_lyrics).toBeUndefined();
  });

  it('claims lyrics for an instrumental too (Spotify: no words): its view opens on the notice', async () => {
    const meta = fixture('metadata-no-lyrics.json');
    meta.language_of_performance = ['zxx'];
    const page = fakePage({ routes: { 'metadata/4': () => json(meta) } });
    await tick();
    expect((await (await page.fetch(NO_LYRICS_META)).json()).has_lyrics).toBe(true);
  });

  it('still claims lyrics for a song nothing was found for before: its view opens on Search again', async () => {
    const page = fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-no-lyrics.json')) } });
    await tick();
    expect((await (await page.fetch(NO_LYRICS_META)).json()).has_lyrics).toBe(true);
  });

  it('passes errors and other URLs through untouched', async () => {
    const page = fakePage({ routes: { 'metadata/4': () => new Response('nope', { status: 500 }), 'other': () => new Response('x') } });
    expect((await page.fetch(NO_LYRICS_META)).status).toBe(500);
    expect(await (await page.fetch('https://spclient.wg.spotify.com/other/thing')).text()).toBe('x');
  });
});

describe('page hook: lyrics Spotify does not have', () => {
  const routes = (lyrics: () => Response) => ({ 'metadata/4': () => json(fixture('metadata-no-lyrics.json')), 'color-lyrics': lyrics });

  it('answers the 404 with lyrics found elsewhere, in Spotify\'s format', async () => {
    const page = fakePage({ routes: routes(() => new Response('', { status: 404 })), answer: () => found });
    await page.fetch(NO_LYRICS_META);
    const res = await page.fetch(lyricsUrl(NO_LYRICS_ID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.lyrics.syncType).toBe('LINE_SYNCED');
    expect(body.lyrics.lines.map((l: any) => [l.startTimeMs, l.words])).toEqual([['1000', 'ずっと'], ['4000', 'そばで']]);
    expect(body.lyrics.providerDisplayName).toBe('LRCLIB · Singable'); // Spotify's footer: "Lyrics provided by …"
    expect(page.calls[0]).toMatchObject({ type: 'findLyrics', data: { id: NO_LYRICS_ID, name: 'まどろみ' } });
  });

  it('keeps the 404 when nothing is found, or the lookup is too slow', async () => {
    for (const answer of [() => null, () => new Promise(() => {})]) {
      const page = fakePage({ routes: routes(() => new Response('', { status: 404 })), answer });
      await page.fetch(NO_LYRICS_META);
      expect((await page.fetch(lyricsUrl(NO_LYRICS_ID))).status).toBe(404);
    }
  });

  it('keeps the 404 when the track\'s metadata never came', async () => {
    const page = fakePage({ routes: { 'color-lyrics': () => new Response('', { status: 404 }) }, answer: () => found });
    expect((await page.fetch(lyricsUrl(NO_LYRICS_ID))).status).toBe(404);
    expect(page.calls).toHaveLength(0);
  });
});

describe('page hook: lyrics Spotify has', () => {
  it('reports them and returns Spotify\'s response unchanged', async () => {
    const native = fixture('color-lyrics-romanized-hindi.json');
    native.lyrics.lines = native.lyrics.lines.map((l: any) => ({ ...l, words: l.words ? 'तुम ही हो' : '' }));
    const page = fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(native) } });
    await page.fetch(HINDI_META);
    const body = await (await page.fetch(lyricsUrl(HINDI_ID))).json();
    expect(body).toEqual(native);
    await tick();
    expect(page.events.find((e) => e.type === 'lyrics')?.data).toMatchObject({ id: HINDI_ID, source: 'spotify' });
    expect(page.calls).toHaveLength(0);
  });

  it('passes a body that is not JSON through untouched', async () => {
    const page = fakePage({ routes: { 'color-lyrics': () => new Response('<html>oops</html>', { status: 200 }) } });
    const res = await page.fetch(lyricsUrl(HINDI_ID));
    expect(await res.text()).toBe('<html>oops</html>');
  });

  it('restores the original script of romanized lyrics, keeping Spotify\'s timings', async () => {
    const roman = fixture('color-lyrics-romanized-hindi.json');
    const page = fakePage({
      routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(roman) },
      answer: (type, data: any) =>
        type === 'restoreNative'
          ? { lines: data.lines.map((t: string, i: number) => ({ startMs: data.times[i], text: t ? `देवनागरी ${i}` : '' })), synced: true, source: 'LRCLIB', aligned: true }
          : null,
    });
    await page.fetch(HINDI_META);
    const body = await (await page.fetch(lyricsUrl(HINDI_ID))).json();
    expect(body.lyrics.lines[0]).toMatchObject({ startTimeMs: '780', words: 'देवनागरी 0' });
    expect(page.calls[0]).toMatchObject({ type: 'restoreNative', data: { synced: true } });
    expect(page.calls[0].data.lines[0]).toBe('Mera dil tera hai, tu kahan hai yaar');
  });

  it('looks for no copy when Spotify already serves the song in its script (a few hooks look romanized)', async () => {
    const roman = fixture('color-lyrics-romanized-hindi.json');
    // Made-up lines: mostly Devanagari, with hooks that look romanized (30% of the lines).
    const words = ['मेरा दिल तेरा है', 'तू कहाँ है यार', 'dhoom dhoom dhoom', 'मैं हर पल तेरी याद में', 'फिर भी मुझे तुझसे प्यार है',
      'dhoom dhoom dhoom', 'सारी रात जागे हम', 'चंदा भी सो गया', 'dhoom machale', 'तेरे लिए'];
    const inScript = { ...roman, lyrics: { ...roman.lyrics, lines: words.map((w, i) => ({ ...roman.lyrics.lines[0], startTimeMs: String(1000 * (i + 1)), words: w })) } };
    const page = fakePage({
      routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(inScript) },
      answer: () => null,
    });
    await page.fetch(HINDI_META);
    await (await page.fetch(lyricsUrl(HINDI_ID))).json();
    await tick();
    expect(page.calls.filter((c) => c.type === 'restoreNative')).toHaveLength(0);
  });

  it('gives a song that is not playing yet (Spotify\'s prefetch) longer to find its original script', async () => {
    const roman = fixture('color-lyrics-romanized-hindi.json');
    const page = fakePage({
      routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(roman) },
      playing: 'Some other song',
      // Slower than nativeMs (200), within nativeAheadMs (600).
      answer: async (type, data: any) => {
        await tick(400);
        return { lines: data.lines.map((t: string, i: number) => ({ startMs: data.times[i], text: t ? `देवनागरी ${i}` : '' })), synced: true, source: 'LRCLIB', aligned: true };
      },
    });
    await page.fetch(HINDI_META);
    const body = await (await page.fetch(lyricsUrl(HINDI_ID))).json();
    expect(body.lyrics.lines[0].words).toBe('देवनागरी 0');
  });

  it('keeps the short wait for the song playing, and once a prefetched song starts', async () => {
    const roman = fixture('color-lyrics-romanized-hindi.json');
    const meta = fixture('metadata-hindi.json');
    const slow = async (_t: string, data: any) => {
      await tick(500);
      return { lines: data.lines.map((t: string, i: number) => ({ startMs: data.times[i], text: 'देवनागरी' })), synced: true, source: 'LRCLIB', aligned: true };
    };
    // Playing: 200 ms, then Spotify's own lines.
    const now = fakePage({ routes: { 'metadata/4': () => json(meta), 'color-lyrics': () => json(roman) }, playing: meta.name, answer: slow });
    await now.fetch(HINDI_META);
    expect(await (await now.fetch(lyricsUrl(HINDI_ID))).json()).toEqual(roman);
    // Prefetched, then it starts playing: no more than 200 ms after that.
    const ahead = fakePage({ routes: { 'metadata/4': () => json(meta), 'color-lyrics': () => json(roman) }, playing: 'Some other song', answer: slow });
    await ahead.fetch(HINDI_META);
    const pending = ahead.fetch(lyricsUrl(HINDI_ID));
    await tick(50);
    ahead.play(meta.name);
    expect(await (await pending).json()).toEqual(roman);
  });

  it('tells a content script that takes over (after an update) about the songs it missed', async () => {
    const roman = fixture('color-lyrics-romanized-hindi.json');
    const page = fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(roman) }, answer: () => null });
    await page.fetch(HINDI_META);
    await page.fetch(lyricsUrl(HINDI_ID));
    await tick();
    const songs = () => page.events.map((e) => e.type).filter((t) => t !== 'alive');
    expect(songs()).toEqual(['meta', 'lyrics']);
    // A new copy of the content script announces itself to the hook that is already running.
    page.connect();
    await tick();
    expect(songs()).toEqual(['meta', 'lyrics', 'meta', 'lyrics']);
    expect(page.events.filter((e) => e.type === 'lyrics')[1].data).toMatchObject({ id: HINDI_ID, kind: 'spotify' });
  });

  it('says it is alive to a content script before any song has gone by', async () => {
    const page = fakePage({ routes: {}, contentLate: true });
    await tick();
    expect(page.events.map((e) => e.type)).toEqual([]);
    page.connect(); // the content script starts after the page script
    await tick();
    expect(page.events.map((e) => e.type)).toEqual(['alive']);
    page.connect(); // and again for a copy that takes over
    await tick();
    expect(page.events.map((e) => e.type)).toEqual(['alive', 'alive']);
  });

  it('leaves a song the listener sent back to Spotify exactly as Spotify has it', async () => {
    const roman = fixture('color-lyrics-romanized-hindi.json');
    const page = fakePage({
      routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(roman) },
      config: { spotifyOnly: [HINDI_ID] },
      answer: () => { throw new Error('should not be asked'); },
    });
    await tick();
    await page.fetch(HINDI_META);
    expect(await (await page.fetch(lyricsUrl(HINDI_ID))).json()).toEqual(roman);
    expect(page.calls).toHaveLength(0);
    await tick();
    expect(page.events.find((e) => e.type === 'lyrics')?.data).toMatchObject({ id: HINDI_ID, kind: 'spotify' });
  });

  it('waits a little for metadata that arrives after the lyrics request', async () => {
    const roman = fixture('color-lyrics-romanized-hindi.json');
    const page = fakePage({
      routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(roman) },
      answer: () => null,
    });
    const pending = page.fetch(lyricsUrl(HINDI_ID));
    await tick(20);
    await page.fetch(HINDI_META);
    await pending;
    expect(page.calls.map((c) => c.type)).toEqual(['restoreNative']);
  });

  // Made-up lines (not a song's lyrics), long enough to compare two copies by.
  const WORDS = ['あおいそらのしたできみをまっている', 'かぜがふいてはながゆれるあさ', 'とおいまちからてがみがとどいた', 'よるのうみにほしがおちていく', 'ちいさなこえでなまえをよんだ', 'あしたもきっとここであえるから'];
  const OTHER = ['みどりのもりでことりがうたうひ', 'ゆきがつもるしずかなふゆのみち', 'ふるいとけいがじかんをきざむ', 'かわのむこうにあかりがみえた', 'ながいさかみちをのぼっていく', 'まどのそとはもうはるのにおい'];
  const unsynced = (lines: string[]) => ({ lyrics: { syncType: 'UNSYNCED', lines: lines.map((words) => ({ startTimeMs: '0', words })), language: 'ja' } });
  const copy = (lines: string[]) => ({ lines: lines.map((text, i) => ({ startMs: 1000 * (i + 1), text })), synced: true, source: 'LRCLIB' });
  const upgraded = async (spotify: string[], answer: unknown) => {
    const meta = fixture('metadata-no-lyrics.json');
    meta.has_lyrics = true;
    const page = fakePage({ routes: { 'metadata/4': () => json(meta), 'color-lyrics': () => json(unsynced(spotify)) }, answer: () => answer });
    await page.fetch(NO_LYRICS_META);
    const lyrics = (await (await page.fetch(lyricsUrl(NO_LYRICS_ID))).json()).lyrics;
    return { syncType: lyrics.syncType as string, kinds: page.events.filter((e) => e.type === 'lyrics').map((e) => e.data.kind), log: page.log().join('\n') };
  };

  it('upgrades unsynced lyrics to a synced copy of the same words', async () => {
    // The copy breaks two lines differently and leaves the last one out: still the same song.
    const theirs = [WORDS[0] + WORDS[1], ...WORDS.slice(2, 5)];
    expect(await upgraded(WORDS, copy(theirs))).toMatchObject({ syncType: 'LINE_SYNCED', kinds: ['upgraded'] });
  });

  it('never takes a synced copy with other words: another song of that name and length', async () => {
    const r = await upgraded(WORDS, copy(OTHER));
    expect(r).toMatchObject({ syncType: 'UNSYNCED', kinds: ['spotify'] });
    expect(r.log).toMatch(/upgrade .* refused/);
  });

  it('never takes a synced copy in another script, or one too short to compare', async () => {
    expect((await upgraded(WORDS, copy(['aoi sora no shita de kimi wo matteiru', 'kaze ga fuite hana ga yureru asa', 'tooi machi kara tegami ga todoita', 'yoru no umi ni hoshi ga ochiteiku']))).syncType).toBe('UNSYNCED');
    expect((await upgraded(['ずっと', 'そばで'], copy(['ずっと', 'そばで']))).syncType).toBe('UNSYNCED');
    // An unsynced copy is no upgrade at all.
    expect((await upgraded(WORDS, { ...copy(WORDS), synced: false })).syncType).toBe('UNSYNCED');
  });
});

describe('page hook: the song playing', () => {
  const meta = { id: 'a'.repeat(22), name: 'Home', artists: ['V'], album: '', durationMs: 1, languages: [], hasLyrics: true };
  const doc = (title: string | undefined, artists: string[]) => ({
    querySelector: (sel: string) => (sel.includes('now-playing') ? { querySelector: () => ({ textContent: title }), querySelectorAll: () => artists.map((textContent) => ({ textContent })) } : null),
  }) as unknown as Document;

  it('is told by title and, when the bar names artists, by artist', () => {
    expect(playingNow(doc('Home', ['V']), meta)).toBe(true);
    expect(playingNow(doc('Home', []), meta)).toBe(true);
    // Another artist's song of the same name is playing: this one was fetched ahead.
    expect(playingNow(doc('Home', ['Vince Gill']), meta)).toBe(false);
    expect(playingNow(doc('Another song', ['V']), meta)).toBe(false);
    // No player bar yet, or no title in it: counts as playing (the short wait).
    expect(playingNow(undefined, meta)).toBe(true);
    expect(playingNow(doc(undefined, []), meta)).toBe(true);
  });
});

describe('page hook: channel', () => {
  it('holds its messages until the content script is listening', async () => {
    const page = fakePage({
      routes: { 'metadata/4': () => json(fixture('metadata-no-lyrics.json')), 'color-lyrics': () => new Response('', { status: 404 }) },
      answer: () => found,
      contentLate: true,
      timing: { lookupMs: 500 },
    });
    await page.fetch(NO_LYRICS_META);
    const pending = page.fetch(lyricsUrl(NO_LYRICS_ID));
    await tick(30);
    expect(page.calls).toHaveLength(0);
    page.connect();
    expect((await pending).status).toBe(200);
    expect(page.events.map((e) => e.type)).toContain('meta');
  });

  it('wraps fetch only once', async () => {
    const page = fakePage({ routes: {} });
    const wrapped = page.win.fetch;
    const { installHook } = await import('../../src/page/hook');
    installHook(page.win);
    expect(page.win.fetch).toBe(wrapped);
  });

  it('keeps a decision log', async () => {
    const page = fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-no-lyrics.json')) } });
    await page.fetch(NO_LYRICS_META);
    expect(page.log().some((l) => l.includes(`meta ${NO_LYRICS_ID} has_lyrics=false lang=ja`))).toBe(true);
  });
});

describe('page hook: the song clock', () => {
  /** A media element as the hook sees one: events, a time, and whether it loops or is in the page. */
  class FakeMedia {
    currentTime = 0;
    paused = true;
    ended = false;
    playbackRate = 1;
    loop = false;
    isConnected = false;
    private fns = new Map<string, (() => void)[]>();
    addEventListener(type: string, fn: () => void) { this.fns.set(type, [...(this.fns.get(type) ?? []), fn]); }
    play() { this.paused = false; this.fire('play'); this.fire('playing'); return Promise.resolve(); }
    fire(type: string) { for (const fn of this.fns.get(type) ?? []) fn(); }
  }

  it('follows the song, never the Canvas looping beside it', async () => {
    const { installHook } = await import('../../src/page/hook');
    const clock: { ms: number }[] = [];
    const listeners: ((e: unknown) => void)[] = [];
    const w: any = {
      location: { origin: 'https://open.spotify.com' },
      document: { querySelector: () => null },
      addEventListener: (type: string, fn: (e: unknown) => void) => { if (type === 'message') listeners.push(fn); },
      postMessage: (data: any) => { if (data?.type === 'clock') clock.push(data.data); },
      fetch: async () => new Response(''),
      HTMLMediaElement: FakeMedia,
      Document: class { createElement() { return new FakeMedia(); } },
    };
    installHook(w);
    // The content script says it is ready: the clock goes to it from then on.
    for (const fn of listeners) fn({ source: w, data: { tag: 'spotify-karaoke-next', dir: 'down', kind: 'ready', data: { spotifyOnly: [] } } });
    const song = new FakeMedia();
    const canvas = Object.assign(new FakeMedia(), { loop: true, isConnected: true });
    void song.play();
    song.currentTime = 61.1;
    song.fire('timeupdate');
    void canvas.play();
    canvas.currentTime = 1.1;
    canvas.fire('timeupdate');
    song.currentTime = 61.4;
    song.fire('timeupdate');
    const times = clock.map((c) => c.ms);
    expect(times).toContain(61100);
    expect(times).toContain(61400);
    expect(times).not.toContain(1100);
  });
});

describe('page hook: lyrics Spotify has not loaded (the mini player asks)', () => {
  const OTHER_ID = '4cOdK2wGLETKBW3PvgPWqT';
  const SIGNED = { authorization: 'Bearer t', 'client-token': 'c', 'app-platform': 'WebPlayer', 'spotify-app-version': '1', accept: 'application/json', 'x-other': 'x' };
  const lyricsPage = () => {
    const native = fixture('color-lyrics-romanized-hindi.json');
    return fakePage({ routes: { 'metadata/4': () => json(fixture('metadata-hindi.json')), 'color-lyrics': () => json(native) } });
  };
  const lyricsAsks = (page: ReturnType<typeof fakePage>) => page.requests.filter((r) => r.url.includes('color-lyrics'));

  it("asks as Spotify last did, for the song named, and reports what comes as Spotify's own", async () => {
    const page = lyricsPage();
    await page.fetch(HINDI_META);
    await page.fetch(lyricsUrl(HINDI_ID), { headers: SIGNED });
    page.loadLyrics(OTHER_ID);
    // The hook waits a little (metaWaitMs) for the song's details, which never come here.
    await new Promise((r) => setTimeout(r, 300));
    const asked = lyricsAsks(page);
    expect(asked).toHaveLength(2);
    expect(asked[1].url).toBe(lyricsUrl(OTHER_ID));
    expect(asked[1].headers).toEqual(SIGNED);
    expect(page.events.filter((e) => e.type === 'lyrics').map((e) => e.data.id)).toContain(OTHER_ID);
  });

  it("before any, builds the address on the server Spotify asks for song details, with that request's sign-in alone", async () => {
    const page = lyricsPage();
    await page.fetch(HINDI_META, { headers: SIGNED });
    page.loadLyrics(OTHER_ID);
    await tick();
    const asked = lyricsAsks(page);
    expect(asked.map((r) => r.url)).toEqual([`https://spclient.wg.spotify.com/color-lyrics/v2/track/${OTHER_ID}?format=json&vocalRemoval=false&market=from_token`]);
    expect(asked[0].headers).toEqual({ authorization: 'Bearer t', 'client-token': 'c', 'app-platform': 'WebPlayer', 'spotify-app-version': '1', accept: 'application/json' });
  });

  it('asks once a song, never for one Spotify asked for itself, and never with nothing to go by', async () => {
    const none = lyricsPage();
    none.loadLyrics(OTHER_ID);
    await tick();
    expect(lyricsAsks(none)).toHaveLength(0);

    const page = lyricsPage();
    await page.fetch(lyricsUrl(HINDI_ID), { headers: SIGNED });
    page.loadLyrics(HINDI_ID);
    page.loadLyrics(OTHER_ID);
    page.loadLyrics(OTHER_ID);
    page.loadLyrics('not a track id');
    await tick();
    expect(lyricsAsks(page).map((r) => r.url)).toEqual([lyricsUrl(HINDI_ID), lyricsUrl(OTHER_ID)]);
  });
});
