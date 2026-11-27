// Unison (unison.betterlyrics.org) as a lyrics source: its formats read, its matches judged,
// its place among the sources, and the credit its terms ask for. Lines here are made up.
// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { linesOf, parseClock, parseTtml, unison } from '../../src/background/lyrics/unison';
import { searchLyrics } from '../../src/background/lyrics/find';
import { showCredit } from '../../src/content/credit';
import type { TrackMeta } from '../../src/shared/types';

const meta: TrackMeta = { id: 'x'.repeat(22), name: 'Paper Moon', artists: ['The Lanterns'], album: 'Night', durationMs: 200_000, isrc: 'QZ1234567890', languages: ['en'], hasLyrics: false };

const TTML = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><head><metadata><ttm:agent xml:id="v1" type="person"/></metadata></head>
<body dur="3:20.100"><div>
<p begin="0:01.500" end="0:04.000" ttm:agent="v1"><span begin="0:01.500" end="0:02.000">Paper</span> <span begin="0:02.000" end="0:02.600">moon,</span> <span begin="0:02.600" end="0:04.000">rise</span><span ttm:role="x-bg"><span begin="0:04.000" end="0:04.500">(rise)</span></span></p>
<p begin="0:05.000" end="0:07.000" ttm:agent="v2"><span begin="0:05.000" end="0:06.000">Don&apos;t</span> <span begin="0:06.000" end="0:07.000">go &amp; hide</span></p>
</div></body></tt>`;

const answer = (data: object | null, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(data ? { success: true, data } : { success: false, code: 'NOT_FOUND' }), { status: data ? status : 404 })) as unknown as typeof fetch;

const entry = (over: object = {}) => ({
  videoId: 'abc123', song: 'Paper Moon', artist: 'The Lanterns', format: 'ttml', syncType: 'richsync', language: 'en', matchedBy: 'isrc',
  submitter: { keyId: 'k1', displayName: 'MoonWriter' }, lyrics: TTML, ...over,
});

describe('Unison times', () => {
  it('reads the clock forms TTML and LRC use', () => {
    expect(parseClock('0:19.737')).toBe(19737);
    expect(parseClock('01:02:03.250')).toBe(3723250);
    expect(parseClock('12.5s')).toBe(12500);
    expect(parseClock('250ms')).toBe(250);
    expect(parseClock('nonsense')).toBeNaN();
  });
});

describe('Unison TTML', () => {
  it('reads each line, its words with their times, backing vocals in their brackets, and the length', () => {
    const t = parseTtml(TTML);
    expect(t.lines).toEqual([{ startMs: 1500, text: 'Paper moon, rise (rise)' }, { startMs: 5000, text: "Don't go & hide" }]);
    expect(t.words[0].map((w) => w.text)).toEqual(['Paper', 'moon,', 'rise', '(rise)']);
    expect(t.words[0][1]).toEqual({ startMs: 2000, endMs: 2600, text: 'moon,' });
    expect(t.durationMs).toBe(200100);
    expect(t.timed).toBe(true);
  });

  it('reads LRC and plain entries too, and keeps word times only for word-timed ones', () => {
    expect(linesOf(entry())).toMatchObject({ synced: true, durationMs: 200100 });
    expect(linesOf(entry()).words).toHaveLength(2);
    expect(linesOf(entry({ syncType: 'linesync' })).words).toBeUndefined();
    expect(linesOf({ format: 'lrc', lyrics: '[00:01.00]one\n[00:02.50]two' })).toMatchObject({ lines: [{ startMs: 1000, text: 'one' }, { startMs: 2500, text: 'two' }], synced: true });
    expect(linesOf({ format: 'plain', lyrics: 'one\ntwo' })).toMatchObject({ synced: false });
  });
});

describe('Unison lookups', () => {
  it('asks by ISRC with the title and artist to fall back on, and credits the song page and submitter', async () => {
    const f = answer(entry());
    const r = await unison(meta, f);
    const url = new URL((f as unknown as { mock: { calls: [string][] } }).mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://unison.betterlyrics.org/lyrics');
    expect(Object.fromEntries(url.searchParams)).toEqual({ isrc: 'QZ1234567890', song: 'Paper Moon', artist: 'The Lanterns' });
    expect(r).toMatchObject({ synced: true, exact: true, language: 'en' });
    expect(r!.words).toHaveLength(2);
    expect(r!.credit).toEqual({ url: 'https://unison.betterlyrics.org/song/abc123', by: 'MoonWriter', byUrl: 'https://unison.betterlyrics.org/curator/k1' });
  });

  it('asks by title, artist and length when the song has no ISRC', async () => {
    const f = answer(entry({ matchedBy: 'song' }));
    await unison({ ...meta, isrc: undefined }, f);
    const url = new URL((f as unknown as { mock: { calls: [string][] } }).mock.calls[0][0]);
    expect(Object.fromEntries(url.searchParams)).toEqual({ song: 'Paper Moon', artist: 'The Lanterns', duration: '200' });
  });

  it('refuses another song found by name, and keeps no timing of another length', async () => {
    expect(await unison(meta, answer(entry({ matchedBy: 'song', song: 'Paper Sun', artist: 'Someone Else' })))).toBeNull();
    // The same song by name, but its timing is for a video 20 s longer: the words stay, untimed.
    const long = TTML.replace('dur="3:20.100"', 'dur="3:40.000"');
    const r = await unison(meta, answer(entry({ lyrics: long })));
    expect(r).toMatchObject({ synced: false });
    expect(r!.lines.every((l) => l.startMs === 0)).toBe(true);
    expect(r!.words).toBeUndefined();
  });

  it('is none for a song Unison doesn\'t have, and a failure for a server error', async () => {
    expect(await unison(meta, answer(null))).toBeNull();
    await expect(unison(meta, vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch)).rejects.toThrow(/Unison HTTP 500/);
  });
});

describe('Unison among the sources', () => {
  const un = (synced: boolean) => async () => ({ lines: [{ startMs: synced ? 900 : 0, text: 'un' }], synced, exact: true, language: 'en', credit: { url: 'https://unison.betterlyrics.org/song/abc123' } });
  const lrSynced = async () => ({ synced: '[00:01.00]lr', plain: 'lr', instrumental: false });
  const yt = (synced: boolean) => async () => ({ lines: [{ startMs: synced ? 500 : 0, text: 'yt' }], synced, source: 'LyricFind via YouTube Music' });

  it('comes after YouTube Music and before LRCLIB, synced before plain, with its credit', async () => {
    expect((await searchLyrics(meta, { lrclib: lrSynced, ytm: yt(true), unison: un(true) })).found?.lines[0].text).toBe('yt');
    const found = (await searchLyrics(meta, { lrclib: lrSynced, ytm: yt(false), unison: un(true) })).found;
    expect(found).toMatchObject({ source: 'Unison', synced: true, credit: { url: 'https://unison.betterlyrics.org/song/abc123' } });
    expect((await searchLyrics(meta, { lrclib: lrSynced, unison: un(false) })).found?.source).toBe('LRCLIB');
  });

  it('makes "not found" not final when it couldn\'t be reached', async () => {
    const r = await searchLyrics(meta, { lrclib: async () => null, unison: async () => { throw new Error('offline'); } });
    expect(r).toMatchObject({ found: null, complete: false });
  });
});

describe('the Unison credit after the lyrics', () => {
  const view = () => {
    document.body.innerHTML = '<div id="view"><div id="lines"><div data-testid="lyrics-line">one</div><div data-testid="lyrics-line">two</div></div></div>';
    return document.getElementById('view')!;
  };
  const credit = { url: 'https://unison.betterlyrics.org/song/abc123', by: 'MoonWriter', byUrl: 'https://unison.betterlyrics.org/curator/k1' };

  it('follows the last line, with both links, once', () => {
    const v = view();
    showCredit(v, 'Unison', credit);
    showCredit(v, 'Unison', credit);
    const lines = [...v.querySelectorAll('#lines > *')];
    expect(lines).toHaveLength(3);
    const line = lines[2] as HTMLElement;
    expect(line.hasAttribute('data-sk-credit')).toBe(true);
    expect(line.textContent).toBe('Lyrics from Unison. Submitted by MoonWriter.');
    expect([...line.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href'), a.target])).toEqual([
      ['Unison', credit.url, '_blank'],
      ['MoonWriter', credit.byUrl, '_blank'],
    ]);
  });

  it('moves back to the end when Spotify adds lines after it, and goes with the lyrics', () => {
    const v = view();
    showCredit(v, 'Unison', credit);
    const more = document.createElement('div');
    more.setAttribute('data-testid', 'lyrics-line');
    v.querySelector('#lines')!.append(more);
    showCredit(v, 'Unison', credit);
    expect(v.querySelector('#lines')!.lastElementChild!.hasAttribute('data-sk-credit')).toBe(true);
    expect(v.querySelectorAll('[data-sk-credit]')).toHaveLength(1);
    showCredit(v, '', null);
    expect(v.querySelectorAll('[data-sk-credit]')).toHaveLength(0);
  });
});
