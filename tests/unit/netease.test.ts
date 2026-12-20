// NetEase, through Singable's server (src/background/lyrics/netease.ts), and its place in the
// search (find.ts): last, and only when no other source has a synced copy. The songs are made
// up and their lines are not lyrics.
import { describe, expect, it, vi } from 'vitest';
import { searchLyrics } from '../../src/background/lyrics/find';
import { askOf, linesOf, netease, type NeteaseCandidate } from '../../src/background/lyrics/netease';
import type { TrackMeta } from '../../src/shared/types';

const meta: TrackMeta = { id: 'n'.repeat(22), name: 'Yume Oyogi', artists: ['JELEE'], album: 'Album', durationMs: 204_000, languages: ['ja'], hasLyrics: false };

const lrc = (lines: string[], credits = true) =>
  [...(credits ? ['[00:00.00] 作词 : Someone', '[00:01.00] 作曲 : Someone', '[00:02.00] 编曲 : Someone'] : []), '[00:05.00]', ...lines.map((l, i) => `[00:${String(10 + i * 4).padStart(2, '0')}.50]${l}`), '[03:20.00]Producer : Someone'].join('\n');
const sung = ['line one', 'line two', 'line three', 'line four', 'line five'];
const candidate = (o: Partial<NeteaseCandidate> = {}): NeteaseCandidate => ({ title: 'Yume Oyogi', artist: 'JELEE', durationS: 204, lrc: lrc(sung), ...o });

const SERVER = 'https://server.example';
function server(answer: () => Response) {
  const asked: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return answer();
  }) as unknown as typeof fetch;
  return { fetchImpl, asked };
}
const answering = (candidates: unknown[]) => server(() => Response.json({ candidates }));

describe('NetEase lyrics', () => {
  it('leaves out the credits NetEase adds, before the song and after it', () => {
    const lines = linesOf(candidate())!;
    expect(lines.map((l) => l.text)).toEqual(sung);
    expect(lines[0]).toEqual({ startMs: 10_500, text: 'line one' });
    for (const credit of ['作詞：Someone', 'Lyrics by: Someone', 'Composed by : Someone', '混音 : Someone', 'OP : Someone']) {
      expect(linesOf(candidate({ lrc: lrc([credit, ...sung]) }))!.map((l) => l.text)).toEqual(sung);
    }
    // A line that merely starts with one of those words is sung.
    expect(linesOf(candidate({ lrc: lrc(['Mix it up tonight', ...sung]) }))![0]!.text).toBe('Mix it up tonight');
  });

  it('takes only synced lyrics with words', () => {
    expect(linesOf(candidate({ lrc: lrc(['one', 'two']) }))).toBeNull();
    expect(linesOf(candidate({ lrc: '' }))).toBeNull();
  });

  it('asks the server for the song as Spotify names it, its first artist and its length', async () => {
    const { fetchImpl, asked } = answering([]);
    await netease({ ...meta, artists: ['JELEE', 'Someone Else'] }, fetchImpl, SERVER);
    expect(new URL(asked[0]!).pathname).toBe('/v1/lyrics');
    expect(Object.fromEntries(new URL(asked[0]!).searchParams)).toEqual({ title: 'Yume Oyogi', artist: 'JELEE', duration: '204' });
    expect(askOf({ ...meta, durationMs: 0 })).toBeNull();
  });

  it('takes the candidate the matcher takes, never another song or a cover of another length', async () => {
    const { fetchImpl } = answering([
      candidate({ title: 'Another Song', lrc: lrc(['wrong one', 'wrong two', 'wrong three', 'wrong four']) }),
      candidate({ durationS: 212 }),
      candidate(),
    ]);
    expect(await netease(meta, fetchImpl, SERVER)).toEqual({ lines: linesOf(candidate()), synced: true, source: 'NetEase' });
    const { fetchImpl: none } = answering([candidate({ title: 'Another Song' })]);
    expect(await netease(meta, none, SERVER)).toBeNull();
  });

  it('ignores what is not a candidate', async () => {
    const { fetchImpl } = answering([null, { title: 'Yume Oyogi' }, 'text', candidate()]);
    expect((await netease(meta, fetchImpl, SERVER))?.lines).toHaveLength(sung.length);
  });

  it('fails when the server or NetEase does, so nothing is taken as "none"', async () => {
    const { fetchImpl } = server(() => new Response('{}', { status: 502 }));
    await expect(netease(meta, fetchImpl, SERVER)).rejects.toThrow('502');
  });

  it('asks nothing in a build without the server', async () => {
    const { fetchImpl } = answering([candidate()]);
    expect(await netease(meta, fetchImpl, '')).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('NetEase in the search', () => {
  const found = { lines: [{ startMs: 1000, text: 'ne' }], synced: true as const, source: 'NetEase' };
  const lrPlain = async () => ({ synced: null, plain: 'lr', instrumental: false });
  const lrSynced = async () => ({ synced: '[00:01.00]lr', plain: 'lr', instrumental: false });

  it('is asked only when no other source has a synced copy', async () => {
    const ne = vi.fn(async () => found);
    expect((await searchLyrics(meta, { lrclib: lrSynced, netease: ne })).found?.source).toBe('LRCLIB');
    expect(ne).not.toHaveBeenCalled();
    expect((await searchLyrics(meta, { lrclib: async () => null, netease: ne })).found).toMatchObject({ source: 'NetEase', synced: true });
    expect(ne).toHaveBeenCalledTimes(1);
  });

  it('comes before a copy out of time', async () => {
    expect((await searchLyrics(meta, { lrclib: lrPlain, netease: async () => found })).found?.source).toBe('NetEase');
  });

  it('having none is a complete answer, and so is failing: never worse than without it', async () => {
    expect(await searchLyrics(meta, { lrclib: async () => null, netease: async () => null })).toMatchObject({ found: null, complete: true });
    expect(await searchLyrics(meta, { lrclib: async () => null, netease: async () => { throw new Error('HTTP 502'); } })).toMatchObject({ found: null, complete: true });
    // A plain copy is still shown while NetEase can't be reached.
    expect(await searchLyrics(meta, { lrclib: lrPlain, netease: async () => { throw new Error('HTTP 502'); } })).toMatchObject({ found: { source: 'LRCLIB', synced: false }, complete: true });
    // The other sources failing still makes it incomplete, as before.
    expect(await searchLyrics(meta, { lrclib: async () => { throw new Error('HTTP 503'); }, netease: async () => null })).toMatchObject({ complete: false });
  });
});
