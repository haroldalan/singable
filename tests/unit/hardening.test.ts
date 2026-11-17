// The 2026-11-14 audit fixes that aren't about matching or the page hook: no cookies on any
// request, the best copy of found lyrics, the cache index, the lists of songs without lyrics,
// YouTube Music's artists, and the AI client's own time limit. Lines here are made up.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeStorage } from '../helpers/chrome';
import type { TrackMeta } from '../../src/shared/types';

/** A fetch that records each request's options and answers by URL. */
function recording(answer: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return answer(url, init);
  }) as typeof fetch;
  return { impl, calls };
}

describe('no cookies on any request the extension makes', () => {
  beforeEach(() => {
    vi.resetModules();
    installChromeStorage();
  });
  const meta: TrackMeta = { id: 'x'.repeat(22), name: 'Song', artists: ['Artist'], album: 'Album', durationMs: 200000, languages: [], hasLyrics: false };
  const omits = (calls: { url: string; init?: RequestInit }[]) => {
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.init?.credentials, c.url).toBe('omit');
  };

  it('YouTube Music: the homepage, search, next and browse, as either client', async () => {
    const { ytm } = await import('../../src/background/lyrics/ytm');
    const search = { contents: [{ musicResponsiveListItemRenderer: {
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Song' }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Artist' }, { text: ' • ' }, { text: 'Album' }, { text: ' • ' }, { text: '3:20' }] } } },
      ],
      playlistItemData: { videoId: 'vid' },
    } }] };
    const next = { contents: { tabs: [{ tabRenderer: { title: 'Lyrics', endpoint: { browseEndpoint: { browseId: 'MPLYt_x' } } } }] } };
    const f = recording((url) => {
      if (!url.includes('/youtubei/')) return new Response('<script>{"INNERTUBE_CLIENT_VERSION":"1.2"}</script>');
      const endpoint = url.split('/v1/')[1].split('?')[0];
      return new Response(JSON.stringify(endpoint === 'search' ? search : endpoint === 'next' ? next : {}));
    });
    await ytm(meta, f.impl);
    expect(f.calls.map((c) => c.url.includes('sk_client=android'))).toContain(true);
    expect(f.calls.some((c) => c.url.includes('/browse'))).toBe(true);
    omits(f.calls);
  });

  it('LRCLIB', async () => {
    const { lrclib } = await import('../../src/background/lyrics/lrclib');
    const f = recording((url) => new Response(url.includes('/get') ? '' : '[]', { status: url.includes('/get') ? 404 : 200 }));
    await lrclib(meta, f.impl);
    omits(f.calls);
  });

  it('Google Translate, its backup, and the backup\'s script', async () => {
    const { googleLines } = await import('../../src/background/text/google');
    const main = recording((_url, init) => {
      const q = new URLSearchParams(String(init?.body)).get('q') ?? '';
      return new Response(JSON.stringify({ sentences: [{ trans: `${q}!`, orig: q }] }));
    });
    await googleLines(['one'], 'en', false, main.impl);
    omits(main.calls);
    // The main endpoint refuses: the backup (the widget's script, then the widget) is asked.
    const backup = recording((url, init) => {
      if (url.includes('translate_http')) return new Response(`x={"X-Goog-Api-Key":"${'k'.repeat(39)}"}`);
      if (url.includes('translate-pa')) return new Response(JSON.stringify([(JSON.parse(String(init?.body)) as [[string[]]])[0][0].map((l) => `${l}?`)]));
      return new Response('', { status: 500 });
    });
    expect((await googleLines(['one'], 'en', false, backup.impl)).backup).toBe(true);
    expect(backup.calls.map((c) => new URL(c.url).hostname)).toEqual(expect.arrayContaining(['translate.googleapis.com', 'translate-pa.googleapis.com']));
    omits(backup.calls);
  });

  it('the translation server', async () => {
    const { aiTranslate } = await import('../../src/background/text/ai');
    const f = recording(() => new Response(JSON.stringify({ translations: ['It is raining'] })));
    await aiTranslate({ lines: ['mazhai peykirathu'], target: 'en', language: 'ta' }, { server: 'https://translate.example', fetch: f.impl });
    omits(f.calls);
  });

  it('and the header rules take the Cookie header off as well, on every rule', async () => {
    const rules: any[] = [];
    (globalThis as any).chrome = {
      runtime: { getURL: (p: string) => `chrome-extension://abcdefghijklmnopabcdefghijklmnop/${p.replace(/^\//, '')}` },
      tabs: { TAB_ID_NONE: -1 },
      declarativeNetRequest: { updateSessionRules: async (o: any) => { rules.push(...o.addRules); }, getSessionRules: async () => rules },
    };
    const net = await import('../../src/background/net');
    await net.installHeaderRules();
    expect(rules.map((r) => r.id).sort()).toEqual(Object.values(net.RULE_IDS).sort());
    for (const r of rules) {
      expect(r.action.requestHeaders, `rule ${r.id}`).toContainEqual({ header: 'cookie', operation: 'remove' });
      expect(r.condition.tabIds).toEqual([-1]);
    }
    // The dictionary's host gets that rule too (the analyzer fetches it itself).
    expect(rules.find((r) => r.id === net.RULE_IDS.DICTIONARY).condition.urlFilter).toBe('||cdn.jsdelivr.net/');
    delete (globalThis as any).chrome;
  });
});

describe('found lyrics: the best copy, not the first', () => {
  const hindi: TrackMeta = { id: 'h'.repeat(22), name: 'Nadi', artists: ['Gayak'], album: '', durationMs: 200000, languages: ['hi'], hasLyrics: false };
  const native = ['नदी के किनारे एक पुराना घर था', 'उसकी खिड़की से चाँद दिखता था', 'हम वहाँ हर शाम बैठा करते थे'];
  const roman = ['nadi ke kinare ek purana ghar tha', 'uski khidki se chaand dikhta tha', 'hum wahan har shaam baitha karte the'];
  const lrcOf = (lines: string[]) => lines.map((l, i) => `[00:0${i + 1}.00]${l}`).join('\n');
  const timed = (lines: string[], source: string) => async () => ({ lines: lines.map((text, i) => ({ startMs: 1000 * (i + 1), text })), synced: true, source });
  const untimed = (lines: string[], source: string) => async () => ({ lines: lines.map((text) => ({ startMs: 0, text })), synced: false, source });

  it('takes a synced copy in the song\'s own script before a romanized one, whichever source has it', async () => {
    const { searchLyrics } = await import('../../src/background/lyrics/find');
    const lrNative = async () => ({ synced: lrcOf(native), plain: native.join('\n'), instrumental: false });
    const lrRoman = async () => ({ synced: lrcOf(roman), plain: roman.join('\n'), instrumental: false });
    // YouTube Music romanized, LRCLIB in Devanagari: LRCLIB's.
    expect((await searchLyrics(hindi, { lrclib: lrNative, ytm: timed(roman, 'YouTube Music') })).found).toMatchObject({ source: 'LRCLIB', synced: true });
    // Both in Devanagari: YouTube Music's, as ever.
    expect((await searchLyrics(hindi, { lrclib: lrNative, ytm: timed(native, 'YouTube Music') })).found?.source).toBe('YouTube Music');
    // Only romanized copies: the usual order.
    expect((await searchLyrics(hindi, { lrclib: lrRoman, ytm: timed(roman, 'YouTube Music') })).found?.source).toBe('YouTube Music');
  });

  it('never trades synced lyrics for unsynced ones to get the script', async () => {
    const { searchLyrics } = await import('../../src/background/lyrics/find');
    const lrRoman = async () => ({ synced: lrcOf(roman), plain: roman.join('\n'), instrumental: false });
    expect((await searchLyrics(hindi, { lrclib: lrRoman, ytm: untimed(native, 'YouTube Music') })).found).toMatchObject({ source: 'LRCLIB', synced: true });
    // Nothing synced anywhere: the unsynced copy in the script.
    const lrPlainRoman = async () => ({ synced: null, plain: roman.join('\n'), instrumental: false });
    const lrPlainNative = async () => ({ synced: null, plain: native.join('\n'), instrumental: false });
    expect((await searchLyrics(hindi, { lrclib: lrPlainNative, ytm: untimed(roman, 'YouTube Music') })).found?.source).toBe('LRCLIB');
    expect((await searchLyrics(hindi, { lrclib: lrPlainRoman, ytm: untimed(native, 'YouTube Music') })).found?.source).toBe('YouTube Music');
  });

  it('has no preference for a song in a Latin-script language, or of unknown language', async () => {
    const { searchLyrics } = await import('../../src/background/lyrics/find');
    const lrNative = async () => ({ synced: lrcOf(native), plain: native.join('\n'), instrumental: false });
    for (const languages of [[], ['es']]) {
      expect((await searchLyrics({ ...hindi, languages }, { lrclib: lrNative, ytm: timed(roman, 'YouTube Music') })).found?.source).toBe('YouTube Music');
    }
  });

  it('LRCLIB: a romanized exact record doesn\'t end the search, and the copy in the script is taken', async () => {
    installChromeStorage();
    const { lrclib, bestRecords } = await import('../../src/background/lyrics/lrclib');
    const rec = (id: number, lines: string[], extra: object = {}) => ({ id, trackName: 'Nadi', artistName: 'Gayak', duration: 200, syncedLyrics: lrcOf(lines), plainLyrics: lines.join('\n'), ...extra });
    const f = recording((url) => new Response(JSON.stringify(url.includes('/get') ? rec(1, roman) : [rec(1, roman), rec(2, native)])));
    expect((await lrclib(hindi, f.impl))?.synced).toContain(native[0]);
    expect(f.calls.some((c) => c.url.includes('/search'))).toBe(true);
    // A song in a Latin-script language: the exact synced record is enough, as before.
    const g = recording((url) => new Response(JSON.stringify(url.includes('/get') ? rec(1, roman) : [])));
    expect((await lrclib({ ...hindi, languages: ['es'] }, g.impl))?.synced).toContain(roman[0]);
    expect(g.calls).toHaveLength(1);
    // Among copies in the same script: the one whose title, artist and length agree best.
    const loose = rec(3, roman, { trackName: 'Nadi - Live', duration: 202 });
    expect(bestRecords([loose, rec(4, roman)], hindi, null).synced?.id).toBe(4);
  });
});

describe('the cache index', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('is read once when requests arrive together, and lists every entry they write', async () => {
    const { local } = installChromeStorage();
    // A slow first read of the index, as when the worker has just woken.
    const realGet = chrome.storage.local.get;
    let indexReads = 0;
    (chrome.storage.local as any).get = async (keys: unknown) => {
      if (keys === 'cache-index') { indexReads++; await new Promise((r) => setTimeout(r, 15)); }
      return (realGet as any)(keys);
    };
    vi.useFakeTimers();
    try {
      const { cacheSet } = await import('../../src/background/cache');
      const writes = Promise.all(['a', 'b', 'c', 'd'].map((k) => cacheSet(k, k, 60_000)));
      await vi.advanceTimersByTimeAsync(50);
      await writes;
      await vi.advanceTimersByTimeAsync(2500); // the index is saved
      expect(indexReads).toBe(1);
      expect(Object.keys(local.get('cache-index') as object).sort()).toEqual(['a', 'b', 'c', 'd']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('adopts entries it doesn\'t list, as the oldest, and leaves what isn\'t a cache entry alone', async () => {
    const { local } = installChromeStorage();
    local.set('orphan', { v: 1, t: Date.now(), ttl: 60_000 });
    local.set('listed', { v: 2, t: Date.now(), ttl: 60_000 });
    local.set('pause:google', { until: 1, strikes: 1 });
    local.set('cache-index', { listed: 6 });
    vi.useFakeTimers();
    try {
      const { cacheGet } = await import('../../src/background/cache');
      expect(await cacheGet('listed')).toBe(2);
      await vi.advanceTimersByTimeAsync(2500);
      const index = local.get('cache-index') as Record<string, number>;
      expect(index.orphan).toBe(0);
      expect(index.listed).toBeGreaterThan(0);
      expect(Object.keys(index).sort()).toEqual(['listed', 'orphan']);
      expect(local.get('cache-swept')).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes entries past their date from the device, read again or not; one written without a date leaves after 90 days', async () => {
    // Expired entries used to go only when someone asked for them again (2026-11-17).
    const { local } = installChromeStorage();
    const DAY = 24 * 3600_000;
    local.set('expired', { v: 1, t: Date.now() - 2 * DAY, ttl: DAY });
    local.set('kept', { v: 2, t: Date.now() - 2 * DAY, ttl: 30 * DAY });
    local.set('undated-old', { v: 3, t: Date.now() - 91 * DAY });
    local.set('undated-recent', { v: 4, t: Date.now() - 10 * DAY });
    local.set('pause:google', { until: 1, strikes: 1 });
    local.set('cache-index', { expired: 1, kept: 2 });
    vi.useFakeTimers();
    try {
      const { cacheGet } = await import('../../src/background/cache');
      expect(await cacheGet('kept')).toBe(2);
      await vi.advanceTimersByTimeAsync(2500);
      expect([...local.keys()].sort()).toEqual(['cache-index', 'cache-swept', 'kept', 'pause:google', 'undated-recent']);
      expect(Object.keys(local.get('cache-index') as object).sort()).toEqual(['kept', 'undated-recent']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('service health across worker restarts', () => {
  it('keeps every service\'s last word when another is recorded by a worker that has read nothing yet', async () => {
    // One record held them all, and a new worker's first write replaced it (2026-11-17).
    vi.resetModules();
    installChromeStorage();
    const first = await import('../../src/background/health');
    first.recordHealth('google', false, 'rate-limited');
    first.recordHealth('ytm', true);
    await new Promise((r) => setTimeout(r, 0));
    vi.resetModules(); // the worker stopped; a new one starts with an empty memory
    const second = await import('../../src/background/health');
    second.recordHealth('lrclib', true);
    await new Promise((r) => setTimeout(r, 0));
    const health = await second.getHealth();
    expect(Object.keys(health).sort()).toEqual(['google', 'lrclib', 'ytm']);
    expect(health.google).toMatchObject({ ok: false, detail: 'rate-limited' });
  });
});

describe('the lists of songs without lyrics', () => {
  it('keep every song when lookups finish together', async () => {
    vi.resetModules();
    installChromeStorage();
    const { findLyrics, knownNoLyrics } = await import('../../src/background/lyrics/find');
    const metas = Array.from({ length: 6 }, (_, i): TrackMeta => ({ id: String(i).repeat(22), name: `Song ${i}`, artists: ['A'], album: '', durationMs: 200000, languages: [], hasLyrics: false }));
    await Promise.all(metas.map((m) => findLyrics(m, { lrclib: async () => null })));
    expect((await knownNoLyrics()).sort()).toEqual(metas.map((m) => m.id).sort());
  });
});

describe('YouTube Music search results', () => {
  const run = (text: string, pageType?: string) => ({ text, ...(pageType ? { navigationEndpoint: { browseEndpoint: { browseId: 'x', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } } } : {}) });
  const item = (second: object[]) => ({ contents: [{ musicResponsiveListItemRenderer: {
    flexColumns: [
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Title' }] } } },
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: second } } },
    ],
    playlistItemData: { videoId: 'vid' },
  } }] });
  const ARTIST = 'MUSIC_PAGE_TYPE_ARTIST';

  it('name their artists by the links to artists\' pages, wherever they stand', async () => {
    const { parseSearch } = await import('../../src/background/lyrics/ytm');
    // As YouTube Music answers (2026-11-14).
    expect(parseSearch(item([run('Lady Gaga', ARTIST), run(' & '), run('Bruno Mars', ARTIST), run(' • '), run('MAYHEM', 'MUSIC_PAGE_TYPE_ALBUM'), run(' • '), run('4:12')]))[0])
      .toMatchObject({ artist: 'Lady Gaga & Bruno Mars', durationS: 252 });
    // A word put in front ("Song • ..."): still the artists.
    expect(parseSearch(item([run('Song'), run(' • '), run('IU', ARTIST), run(' • '), run('Album'), run(' • '), run('3:05')]))[0].artist).toBe('IU');
    // No links at all: the first part, as before.
    expect(parseSearch(item([run('Naoko Gushima'), run(' • '), run('Best'), run(' • '), run('4:11')]))[0].artist).toBe('Naoko Gushima');
  });
});

describe('the AI client\'s own time limit', () => {
  it('is not an outage: the song is asked about again later, other songs as usual', async () => {
    vi.resetModules();
    const { local } = installChromeStorage();
    const { aiTranslate } = await import('../../src/background/text/ai');
    const slow = (async () => { throw Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' }); }) as unknown as typeof fetch;
    const req = { lines: ['mazhai peykirathu'], target: 'en', language: 'ta' };
    expect(await aiTranslate(req, { server: 'https://translate.example', fetch: slow })).toMatchObject({ unavailable: 'queued' });
    expect(local.has('pause:ai')).toBe(false);
    // Another song is asked at once; the slow one waits its ten minutes without a request.
    const ok = recording(() => new Response(JSON.stringify({ translations: ['The sun is out'] })));
    expect(await aiTranslate({ ...req, lines: ['veyil adikkirathu'] }, { server: 'https://translate.example', fetch: ok.impl })).toEqual({ translated: ['The sun is out'], gaps: 0 });
    expect(await aiTranslate(req, { server: 'https://translate.example', fetch: ok.impl })).toEqual({ unavailable: 'queued' });
    expect(ok.calls).toHaveLength(1);
    // A server that can't be reached at all is still an outage.
    const down = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    expect(await aiTranslate({ ...req, lines: ['kaatru veesukirathu'] }, { server: 'https://translate.example', fetch: down })).toMatchObject({ unavailable: 'paused' });
  });
});

describe('the backup translator\'s key', () => {
  const KEYED = (k: string) => `x={"X-Goog-Api-Key":"${k.repeat(39)}"}`;
  // As Google's loader writes the script's address (2026-11-14), shortened.
  const LOADER = String.raw`(function(){var c=["translate_http\/_\/ss\/k\\u003dtranslate_http.tr.zZ.L.W.O\/am\\u003dAAAAGA\/d\\u003d0\/rs\\u003dAN8S-a\/m\\u003del_main_css\x22,\x22https:\/\/translate.googleapis.com\x22,\x22translate_http\/_\/js\/k\\u003dtranslate_http.tr.en_GB.WoVb.O\/am\\u003dAAAAGA\/d\\u003d1\/ed\\u003d1\/rs\\u003dAN8S-b\/m\\u003del_main\x22,\x22TE_20261110\x22]})()`;
  const CURRENT = 'https://translate.googleapis.com/_/translate_http/_/js/k=translate_http.tr.en_GB.WoVb.O/am=AAAAGA/d=1/ed=1/rs=AN8S-b/m=el_main';

  it('finds the widget script\'s current address in Google\'s loader, not its stylesheet', async () => {
    const { scriptFromLoader } = await import('../../src/background/text/googleWidget');
    expect(scriptFromLoader(LOADER)).toBe(CURRENT);
    expect(scriptFromLoader(LOADER.replace(/\\\\u003d/g, String.raw`\x3d`))).toBe(CURRENT);
    expect(scriptFromLoader('nothing here')).toBeNull();
  });

  it('comes from the kept script; from the loader\'s when Google has moved it, or refuses the key', async () => {
    vi.resetModules();
    installChromeStorage();
    const { widgetTranslate, resetWidget } = await import('../../src/background/text/googleWidget');
    const answer = (init?: RequestInit) => new Response(JSON.stringify([(JSON.parse(String(init?.body)) as [[string[]]])[0][0].map((l) => `${l}?`)]));
    const keyOf = (init?: RequestInit) => (init?.headers as Record<string, string>)['x-goog-api-key'];
    // The kept script is gone (404): the loader's is read.
    const moved = recording((url, init) => {
      if (url.includes('translate_a/element.js')) return new Response(LOADER);
      if (url === CURRENT) return new Response(KEYED('n'));
      if (url.includes('translate_http')) return new Response('', { status: 404 });
      return keyOf(init) === 'n'.repeat(39) ? answer(init) : new Response('', { status: 403 });
    });
    expect(await widgetTranslate(['one'], 'en', moved.impl)).toEqual(['one?']);
    // The kept script still answers, with a key Google no longer takes: the loader's, once.
    resetWidget();
    const stale = recording((url, init) => {
      if (url.includes('translate_a/element.js')) return new Response(LOADER);
      if (url === CURRENT) return new Response(KEYED('n'));
      if (url.includes('translate_http')) return new Response(KEYED('o'));
      return keyOf(init) === 'n'.repeat(39) ? answer(init) : new Response('', { status: 403 });
    });
    expect(await widgetTranslate(['two'], 'en', stale.impl)).toEqual(['two?']);
    expect(stale.calls.filter((c) => c.url.includes('translate-pa'))).toHaveLength(2);
    for (const c of [...moved.calls, ...stale.calls]) expect(c.init?.credentials, c.url).toBe('omit');
  });
});

describe('Punjabi, written in either script', () => {
  // Made-up lines, the same in Latin letters, Shahmukhi and Gurmukhi.
  const roman = ['Dil mera tere naal', 'Sajan milan di raat', 'Kadi na jana door', 'Tere bina ki karna', 'Rab da naan le ke', 'Mele vich milange'];
  const shahmukhi = ['دل میرا تیرے نال', 'سجن ملن دی رات', 'کدی نہ جانا دور', 'تیرے بنا کی کرنا', 'رب دا ناں لے کے', 'میلے وچ ملاں گے'];
  const gurmukhi = ['ਦਿਲ ਮੇਰਾ ਤੇਰੇ ਨਾਲ', 'ਸਜਨ ਮਿਲਨ ਦੀ ਰਾਤ', 'ਕਦੀ ਨਾ ਜਾਣਾ ਦੂਰ', 'ਤੇਰੇ ਬਿਨਾ ਕੀ ਕਰਨਾ', 'ਰੱਬ ਦਾ ਨਾਂ ਲੈ ਕੇ', 'ਮੇਲੇ ਵਿਚ ਮਿਲਾਂਗੇ'];
  const copy = (lines: string[]) => ({ lines: lines.map((text) => ({ startMs: 0, text })), synced: false, durationKnown: true });
  const meta = (languages: string[]): TrackMeta => ({ id: 'p'.repeat(22), name: 'Dil', artists: ['Gayak'], album: '', durationMs: 200000, languages, hasLyrics: true });
  const search = async (languages: string[], copies: ReturnType<typeof copy>[]) => {
    const { searchNative } = await import('../../src/background/lyrics/native');
    const { romanizeLines } = await import('../../src/background/text/romanize');
    const romanize = (lines: string[], script: any) => romanizeLines(lines, script, { google: async () => { throw new Error('local only'); } });
    return (await searchNative({ meta: meta(languages), lines: roman, times: roman.map(() => 0), synced: false }, { lrclib: async () => copies, romanize })).result;
  };

  it('is restored from a Shahmukhi copy when that is what there is', async () => {
    expect((await search(['pa'], [copy(shahmukhi)]))?.lines[0].text).toBe(shahmukhi[0]);
  });

  it('is restored from the Gurmukhi copy when both are there', async () => {
    expect((await search(['pa'], [copy(shahmukhi), copy(gurmukhi)]))?.lines[0].text).toBe(gurmukhi[0]);
  });

  it('only Punjabi: a Hindi song is never restored from an Arabic-script copy', async () => {
    expect(await search(['hi'], [copy(shahmukhi)])).toBeNull();
    const { otherScripts } = await import('../../src/shared/scripts');
    expect(otherScripts(['pa'])).toEqual(['Arab']);
    expect(otherScripts(['hi'])).toEqual([]);
    expect(otherScripts(['en', 'pa-PK'])).toEqual(['Arab']);
  });
});

describe('a native-script lookup, while Spotify\'s lyrics are held', () => {
  const roman = ['Dil mera tere naal', 'Sajan milan di raat', 'Kadi na jana door', 'Tere bina ki karna', 'Rab da naan le ke', 'Mele vich milange'];
  const gurmukhi = ['ਦਿਲ ਮੇਰਾ ਤੇਰੇ ਨਾਲ', 'ਸਜਨ ਮਿਲਨ ਦੀ ਰਾਤ', 'ਕਦੀ ਨਾ ਜਾਣਾ ਦੂਰ', 'ਤੇਰੇ ਬਿਨਾ ਕੀ ਕਰਨਾ', 'ਰੱਬ ਦਾ ਨਾਂ ਲੈ ਕੇ', 'ਮੇਲੇ ਵਿਚ ਮਿਲਾਂਗੇ'];
  const other = ['ਬਾਜ਼ਾਰ ਵਿਚ ਬਹੁਤ ਭੀੜ ਹੈ', 'ਸਾਰੇ ਲੋਕ ਤਿਆਰੀ ਕਰ ਰਹੇ ਹਨ', 'ਮਿਠਾਈ ਦੀ ਦੁਕਾਨ ਤੇ ਕਤਾਰ ਹੈ', 'ਬੱਚੇ ਪਤੰਗ ਉਡਾ ਰਹੇ ਹਨ', 'ਸ਼ਾਮ ਨੂੰ ਮੇਲਾ ਲੱਗੇਗਾ', 'ਢੋਲ ਵੱਜਣ ਲੱਗ ਪਿਆ ਹੈ'];
  const lines = (l: string[]) => l.map((text) => ({ startMs: 0, text }));
  const meta: TrackMeta = { id: 'q'.repeat(22), name: 'Dil', artists: ['Gayak'], album: '', durationMs: 200000, languages: ['pa'], hasLyrics: true };
  const req = { meta, lines: roman, times: roman.map(() => 0), synced: false };
  const romanizer = async () => {
    const { romanizeLines } = await import('../../src/background/text/romanize');
    return (l: string[], script: any) => romanizeLines(l, script, { google: async () => { throw new Error('local only'); } });
  };

  it('doesn\'t wait for LRCLIB when YouTube Music\'s licensed copy is the song', async () => {
    const { searchNative } = await import('../../src/background/lyrics/native');
    const never = new Promise<never>(() => {});
    const out = await searchNative(req, { ytm: async () => ({ lines: lines(gurmukhi), synced: false, source: 'YouTube Music' }), lrclib: () => never, romanize: await romanizer() });
    expect(out.result).toMatchObject({ source: 'YouTube Music' });
  });

  it('takes LRCLIB\'s copy when YouTube Music has none, or another song', async () => {
    const { searchNative } = await import('../../src/background/lyrics/native');
    const lrclib = async () => [{ lines: lines(gurmukhi), synced: false, durationKnown: true }];
    const romanize = await romanizer();
    expect((await searchNative(req, { ytm: async () => null, lrclib, romanize })).result?.source).toBe('LRCLIB');
    expect((await searchNative(req, { ytm: async () => ({ lines: lines(other), synced: false, source: 'YouTube Music' }), lrclib, romanize })).result?.source).toBe('LRCLIB');
  });

  it('asks LRCLIB for every copy with its three requests at once', async () => {
    installChromeStorage();
    const { lrclibCandidates } = await import('../../src/background/lyrics/lrclib');
    let open = 0;
    let most = 0;
    const f = recording(async (url) => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 10));
      open--;
      return new Response(url.includes('/get') ? '' : '[]', { status: url.includes('/get') ? 404 : 200 });
    });
    await lrclibCandidates(meta, f.impl, { deep: true });
    expect(f.calls).toHaveLength(3);
    expect(most).toBe(3);
  });

  it('asks YouTube Music by ISRC and by name at once, and never a third time', async () => {
    installChromeStorage();
    const { findYtmSong } = await import('../../src/background/lyrics/ytm');
    const item = (title: string, videoId: string, artist = 'Gayak', length = '3:20') => ({ musicResponsiveListItemRenderer: {
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: artist }, { text: ' • ' }, { text: 'Album' }, { text: ' • ' }, { text: length }] } } },
      ],
      playlistItemData: { videoId },
    } });
    const withIsrc = { ...meta, isrc: 'INABC2600001' };
    const fake = (isrcKnown: boolean) => {
      let open = 0;
      let most = 0;
      const f = recording(async (url, init) => {
        if (!url.includes('/youtubei/')) return new Response('<script>{"INNERTUBE_CLIENT_VERSION":"1.2"}</script>');
        most = Math.max(most, ++open);
        await new Promise((r) => setTimeout(r, 10));
        open--;
        const query = JSON.parse(String(init?.body)).query as string;
        const byIsrc = query === 'INABC2600001';
        return new Response(JSON.stringify({ contents: byIsrc ? (isrcKnown ? [item('Dil', 'by-isrc')] : [item('Something Else Entirely', 'wrong', 'Nobody', '4:55')]) : [item('Dil', 'by-name')] }));
      });
      return { f, searches: () => f.calls.filter((c) => c.url.includes('/search')).length, most: () => most };
    };
    // The ISRC is known: its result, with the search by name already asked (one request more).
    const known = fake(true);
    expect(await findYtmSong(withIsrc, known.f.impl, { eager: true })).toMatchObject({ videoId: 'by-isrc', by: 'isrc' });
    expect([known.searches(), known.most()]).toEqual([2, 2]);
    // Not known: the search by name, which was under way, with no third request.
    const unknown = fake(false);
    expect(await findYtmSong(withIsrc, unknown.f.impl, { eager: true })).toMatchObject({ videoId: 'by-name', by: 'name' });
    expect([unknown.searches(), unknown.most()]).toEqual([2, 2]);
    // An ordinary lookup (nothing is held for it): one search when the ISRC finds the song.
    const plain = fake(true);
    expect(await findYtmSong(withIsrc, plain.f.impl)).toMatchObject({ by: 'isrc' });
    expect([plain.searches(), plain.most()]).toEqual([1, 1]);
  });
});
