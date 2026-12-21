// NetEase passed on (src/lyrics.ts, GET /v1/lyrics). NetEase is a stub answering as it does
// (2026-12-20); the songs are made up and their lines are not lyrics.
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import { handle } from '../src/http';
import { MAX_CANDIDATES, QUICK_MS, isInstrumental, neteaseCandidates, parseAsk, searchQuery, type Candidate, type LyricsEdge } from '../src/lyrics';
import type { Point } from '../src/stats';

const lrc = (n = 6) => ['[00:00.00] 作词 : someone', '[00:01.00] 作曲 : someone', ...Array.from({ length: n }, (_, i) => `[00:${String(10 + i * 3).padStart(2, '0')}.00]line ${i + 1}`)].join('\n');

type Song = { id: number; name: string; ar: { name: string }[]; dt: number };
const song = (id: number, name: string, artist: string, seconds: number): Song => ({ id, name, ar: [{ name: artist }], dt: seconds * 1000 });

/** NetEase: a search answering `songs`, and lyrics per song id (an Error: that request fails). */
function stub(songs: Song[], lyrics: Record<number, unknown> = {}) {
  const asked: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.includes('/cloudsearch/')) return Response.json({ code: 200, result: { songs } });
    const id = Number(new URL(url).searchParams.get('id'));
    const l = lyrics[id] ?? { code: 200, lrc: { lyric: lrc() } };
    if (l instanceof Error) throw l;
    return Response.json(l);
  }) as unknown as typeof fetch;
  return { fetchImpl, asked };
}

const ask = { title: 'Yume Oyogi', artist: 'JELEE', durationS: 204 };

describe('the question', () => {
  const at = (q: string) => parseAsk(new URL(`https://x/v1/lyrics?${q}`));

  it('takes a title, an artist and a length in seconds', () => {
    expect(at('title=A%20song&artist=Someone&duration=204')).toEqual({ title: 'A song', artist: 'Someone', durationS: 204 });
    expect(at('title=A%20song&duration=204')).toEqual({ title: 'A song', artist: '', durationS: 204 });
  });

  it('refuses anything else', () => {
    expect(at('artist=Someone&duration=204')).toBeNull();
    expect(at('title=A&artist=B&duration=')).toBeNull();
    expect(at('title=A&artist=B&duration=3.5')).toBeNull();
    expect(at('title=A&artist=B&duration=0')).toBeNull();
    expect(at('title=A&artist=B&duration=99999')).toBeNull();
    expect(at(`title=${'a'.repeat(301)}&artist=B&duration=200`)).toBeNull();
  });

  it('searches for the name and singer, without what Spotify adds about the release', () => {
    expect(searchQuery('Tsuki (feat. Someone)', 'JELEE')).toBe('Tsuki JELEE');
    expect(searchQuery('Hikari - From "Some Anime"', 'Singer')).toBe('Hikari Singer');
    expect(searchQuery('Song (Prod. Vaundy)', 'Singer')).toBe('Song Singer');
    // A title that is only a bracket keeps it.
    expect(searchQuery('(feat. X)', 'Singer')).toBe('(feat. X) Singer');
    // Notes that name the song stay: "Butter (Hotter Remix)" is another recording.
    expect(searchQuery('Butter (Hotter Remix)', 'BTS')).toBe('Butter (Hotter Remix) BTS');
  });

  it('knows versions without the singing', () => {
    for (const t of ['Song (Instrumental)', 'Song (Inst.)', 'Song Off Vocal', 'Song (伴奏)', 'Song (カラオケ)', 'Song - Karaoke']) expect(isInstrumental(t)).toBe(true);
    for (const t of ['Instinct', 'Song', 'Installation']) expect(isInstrumental(t)).toBe(false);
  });
});

describe('NetEase', () => {
  it('keeps songs within 3 s, never an instrumental, the singer first, and fetches at most three', async () => {
    const { fetchImpl, asked } = stub([
      song(1, 'Yume Oyogi', 'Some Cover Singer', 204),
      song(2, 'Yume Oyogi (Instrumental)', 'JELEE', 204),
      song(3, 'Yume Oyogi', 'JELEE', 205),
      song(4, 'Yume Oyogi', 'JELEE', 210),
      song(5, 'Yume Oyogi (Live)', 'jelee', 202),
      song(6, 'Yume Oyogi', 'Another Cover', 203),
      song(7, 'Yume Oyogi', 'A Third Cover', 204),
    ]);
    const out = await neteaseCandidates(ask, fetchImpl);
    // The singer's own (3 and 5: case and spacing aside), then the rest in NetEase's order; 2 and 4 are out.
    expect(out.map((c) => c.artist)).toEqual(['JELEE', 'jelee', 'Some Cover Singer']);
    expect(out[0]).toMatchObject({ title: 'Yume Oyogi', durationS: 205 });
    expect(asked.filter((u) => u.includes('/song/lyric'))).toHaveLength(MAX_CANDIDATES);
    expect(asked[0]).toContain('s=Yume+Oyogi+JELEE');
  });

  it('asks for an instrumental only when the song is one', async () => {
    const { fetchImpl } = stub([song(1, 'Yume Oyogi', 'JELEE', 204), song(2, 'Yume Oyogi (Instrumental)', 'JELEE', 204)]);
    expect((await neteaseCandidates({ ...ask, title: 'Yume Oyogi (Instrumental)' }, fetchImpl)).map((c) => c.title)).toEqual(['Yume Oyogi (Instrumental)']);
  });

  it('leaves out songs without timed words', async () => {
    const { fetchImpl } = stub(
      [1, 2, 3, 4].map((id) => song(id, 'Yume Oyogi', 'JELEE', 204)),
      {
        1: { code: 200, nolyric: true },
        2: { code: 200, pureMusic: true, lrc: { lyric: '[00:00.00] 纯音乐，请欣赏' } },
        3: { code: 200, lrc: { lyric: 'plain\nwords\nonly\nhere\nno\ntimes' } },
      },
    );
    // 4 is past the first three, so nothing at all.
    expect(await neteaseCandidates(ask, fetchImpl)).toEqual([]);
  });

  it('says none when NetEase has nothing near the length', async () => {
    const { fetchImpl, asked } = stub([song(1, 'Yume Oyogi', 'JELEE', 240)]);
    expect(await neteaseCandidates(ask, fetchImpl)).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  /** The answer, without waiting for the pause before a request is asked again. */
  const settled = async <T>(run: () => Promise<T>): Promise<T> => {
    vi.useFakeTimers();
    try {
      const p = run();
      p.catch(() => {});
      await vi.runAllTimersAsync();
      return await p;
    } finally {
      vi.useRealTimers();
    }
  };
  /** A fetch giving these answers in turn, the last one from then on. */
  const inTurn = (...answers: (() => Response)[]) => {
    let i = 0;
    return vi.fn(async () => answers[Math.min(i++, answers.length - 1)]!()) as unknown as typeof fetch;
  };
  const throws = (e: Error) => () => { throw e; };

  it('fails, rather than says none, when NetEase cannot be reached, and says why', async () => {
    const cases: [() => Response, string][] = [
      [throws(new TypeError('network')), 'search unreachable'],
      [throws(new DOMException('too slow', 'TimeoutError')), 'search timeout'],
      [() => new Response('busy', { status: 503 }), 'search http 503'],
      [() => new Response('<html>'), 'search not json'],
      [() => Response.json(null), 'search not json'],
      [() => Response.json({ code: -460 }), 'search code -460'],
    ];
    for (const [answer, why] of cases) {
      const failed: string[] = [];
      const fetchImpl = inTurn(answer);
      await expect(settled(() => neteaseCandidates(ask, fetchImpl, (w) => failed.push(w)))).rejects.toMatchObject({ why });
      // Asked twice, never more.
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(failed).toEqual([why, why]);
    }
  });

  it('asks once more after a quick failure, and gives that answer', async () => {
    const failed: string[] = [];
    const fetchImpl = inTurn(
      () => new Response('', { status: 503 }),
      () => Response.json({ code: 200, result: { songs: [song(1, 'Yume Oyogi', 'JELEE', 204)] } }),
      () => Response.json({ code: -460 }),
      () => Response.json({ code: 200, lrc: { lyric: lrc() } }),
    );
    expect(await settled(() => neteaseCandidates(ask, fetchImpl, (w) => failed.push(w)))).toHaveLength(1);
    expect(failed).toEqual(['search http 503', 'lyrics code -460']);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('does not ask again after a slow failure', async () => {
    const fetchImpl = vi.fn(() => new Promise<Response>((_, no) => setTimeout(() => no(new DOMException('too slow', 'TimeoutError')), QUICK_MS + 1))) as unknown as typeof fetch;
    await expect(settled(() => neteaseCandidates(ask, fetchImpl))).rejects.toMatchObject({ why: 'search timeout' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('fails when a lyrics request fails and no other has the song (never kept as none)', async () => {
    // Unreachable, or refused with a code of NetEase's own.
    for (const [lost, why] of [[new TypeError('network'), 'lyrics unreachable'], [{ code: -460 }, 'lyrics code -460']] as const) {
      const { fetchImpl } = stub([song(1, 'Yume Oyogi', 'JELEE', 204), song(2, 'Yume Oyogi', 'JELEE', 204)], { 1: lost, 2: { nolyric: true } });
      await expect(settled(() => neteaseCandidates(ask, fetchImpl))).rejects.toMatchObject({ why });
    }
  });

  it('keeps the others when one lyrics request fails', async () => {
    const { fetchImpl } = stub([song(1, 'Yume Oyogi', 'JELEE', 204), song(2, 'Yume Oyogi', 'JELEE', 204)], { 1: new TypeError('network') });
    expect(await settled(() => neteaseCandidates(ask, fetchImpl))).toHaveLength(1);
  });
});

describe('GET /v1/lyrics', () => {
  const env = { IP_SALT: 'salt', TARGETS: 'en' } as unknown as Env;
  const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
  const get = (q = 'title=Yume%20Oyogi&artist=JELEE&duration=204', origin: string | null = ORIGIN) =>
    new Request(`https://server.example/v1/lyrics?${q}`, { headers: origin ? { origin } : {} });
  const found: Candidate[] = [{ title: 'Yume Oyogi', artist: 'JELEE', durationS: 204, lrc: lrc() }];
  function memoryEdge(): LyricsEdge & { store: Map<string, Candidate[]> } {
    const store = new Map<string, Candidate[]>();
    return { store, get: async (k) => store.get(k) ?? null, put: async (k, c) => { store.set(k, c); } };
  }
  const run = async (req: Request, o: Parameters<typeof handle>[2]) => {
    const points: Point[] = [];
    const later: Promise<unknown>[] = [];
    const res = await handle(req, env, { record: (p) => points.push(p), ...o }, (p) => later.push(p));
    await Promise.all(later);
    return { res, point: points[0]! };
  };

  it('answers from NetEase, then from the data centre\'s cache without asking again', async () => {
    const edge = memoryEdge();
    const netease = vi.fn(async () => found);
    const first = await run(get(), { lyricsEdge: edge, netease });
    expect(first.res.status).toBe(200);
    expect(await first.res.json()).toEqual({ candidates: found });
    expect(first.res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(first.point).toMatchObject({ route: 'lyrics', what: 'found' });
    expect(netease).toHaveBeenCalledWith({ title: 'Yume Oyogi', artist: 'JELEE', durationS: 204 }, expect.any(Function));
    const again = await run(get(), { lyricsEdge: edge, netease });
    expect(await again.res.json()).toEqual({ candidates: found });
    expect(again.res.headers.get('x-source')).toBe('edge');
    expect(again.point.what).toBe('edge');
    expect(netease).toHaveBeenCalledTimes(1);
  });

  it('keeps "none" too, so a song NetEase lacks isn\'t asked for by every listener', async () => {
    const edge = memoryEdge();
    const netease = vi.fn(async () => []);
    expect((await run(get(), { lyricsEdge: edge, netease })).point.what).toBe('none');
    const again = await run(get(), { lyricsEdge: edge, netease });
    expect(await again.res.json()).toEqual({ candidates: [] });
    expect(again.point.what).toBe('edge-none');
    expect(netease).toHaveBeenCalledTimes(1);
  });

  it('says 502 and keeps nothing when NetEase fails, so the next listener asks again', async () => {
    const { UpstreamFailed } = await import('../src/lyrics');
    const edge = memoryEdge();
    const { res, point } = await run(get(), { lyricsEdge: edge, netease: async (_, failed) => { failed('search http 503'); throw new UpstreamFailed('search http 503'); } });
    expect(res.status).toBe(502);
    expect(point).toMatchObject({ what: 'upstream-failed', why: 'search http 503' });
    expect(edge.store.size).toBe(0);
  });

  it('counts a failure that asking again made good, with the answer', async () => {
    const { res, point } = await run(get(), { lyricsEdge: null, netease: async (_, failed) => { failed('search http 503'); return found; } });
    expect(res.status).toBe(200);
    expect(point).toMatchObject({ what: 'found', why: 'search http 503' });
  });

  it('refuses websites, bad questions and other methods before asking NetEase', async () => {
    const netease = vi.fn(async () => found);
    expect((await run(get(undefined, 'https://evil.example'), { lyricsEdge: null, netease })).res.status).toBe(403);
    expect((await run(get('title=&artist=JELEE&duration=204'), { lyricsEdge: null, netease })).res.status).toBe(400);
    const post = new Request('https://server.example/v1/lyrics?title=A&artist=B&duration=200', { method: 'POST', headers: { origin: ORIGIN } });
    expect((await run(post, { lyricsEdge: null, netease })).res.status).toBe(405);
    expect(netease).not.toHaveBeenCalled();
  });

  it('counts a question that reaches NetEase against the listener\'s minute', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const limited = { ...env, RATE_LIMITER: { limit } } as unknown as Env;
    const netease = vi.fn(async () => found);
    const res = await handle(get(), limited, { lyricsEdge: null, netease, record: () => {} });
    expect(res.status).toBe(429);
    expect(netease).not.toHaveBeenCalled();
    // A cached answer costs the listener nothing.
    const edge = memoryEdge();
    await handle(get(), env, { lyricsEdge: edge, netease, record: () => {} }, (p) => void p);
    limit.mockClear();
    expect((await handle(get(), limited, { lyricsEdge: edge, netease, record: () => {} })).status).toBe(200);
    expect(limit).not.toHaveBeenCalled();
  });
});
