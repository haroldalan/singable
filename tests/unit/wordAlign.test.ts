// Word timing from Unison laid onto the lines shown (wordAlign.ts, timing.ts), and its credit
// in Spotify's footer. Lines here are made up.
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { alignWords, type TimedLine } from '../../src/shared/wordAlign';
import { creditTiming } from '../../src/content/credit';
import { installChromeStorage } from '../helpers/chrome';
import type { TimedWord, TrackMeta } from '../../src/shared/types';

/** A word-timed copy: each line's words 400 ms apart, from the line's start. */
function copy(lines: [number, string][]): { lines: TimedLine[]; words: TimedWord[][] } {
  return {
    lines: lines.map(([startMs, text]) => ({ startMs, text })),
    words: lines.map(([startMs, text]) => text.split(' ').map((w, i) => ({ startMs: startMs + i * 400, endMs: startMs + i * 400 + 350, text: w }))),
  };
}
const shown = (lines: [number, string][]): TimedLine[] => lines.map(([startMs, text]) => ({ startMs, text }));
const joined = (w: TimedWord[] | null) => w?.map((x) => x.text).join('');

describe('word timing laid onto the lines shown', () => {
  it('follows the words across different line breaks, and keeps the shown text whole', () => {
    const src = copy([[1000, 'paper moon'], [1800, 'rise'], [4000, 'over the'], [4800, 'lantern sea'], [8000, 'hold the light'], [12000, 'all night long']]);
    const a = alignWords(shown([[1000, 'Paper moon, rise'], [4000, 'Over the lantern sea'], [8000, 'Hold the light'], [12000, 'All night long']]), src);
    expect(a.words.map(joined)).toEqual(['Paper moon, rise', 'Over the lantern sea', 'Hold the light', 'All night long']);
    expect(a.words[0]!.map((w) => [w.startMs, w.endMs])).toEqual([[1000, 1350], [1400, 1750], [1800, 2150]]);
    expect(a.words[1]![2].startMs).toBe(4800);
  });

  it("puts a copy timed a little ahead back on the shown lines' clock", () => {
    const lines: [number, string][] = [[1000, 'paper moon rise'], [4000, 'over the lantern sea'], [8000, 'hold the light'], [12000, 'all night long']];
    const a = alignWords(shown(lines), copy(lines.map(([t, s]) => [t + 300, s])));
    expect(a.offsetMs).toBe(300);
    expect(a.words.map((w) => w![0].startMs)).toEqual([1000, 4000, 8000, 12000]);
  });

  it('leaves untimed a line the copy writes differently', () => {
    const a = alignWords(
      shown([[1000, 'paper moon rise'], [4000, 'la la la la'], [8000, 'hold the light'], [12000, 'all night long']]),
      copy([[1000, 'paper moon rise'], [4000, 'na na na na'], [8000, 'hold the light'], [12000, 'all night long']]),
    );
    expect(a.words.map(Boolean)).toEqual([true, false, true, true]);
  });

  it('gives a missing word a time between its neighbours, never going back', () => {
    const a = alignWords(
      shown([[1000, 'paper silver moon rise'], [4000, 'over the lantern sea'], [8000, 'hold the light']]),
      copy([[1000, 'paper moon rise'], [4000, 'over the lantern sea'], [8000, 'hold the light']]),
    );
    const w = a.words[0]!;
    expect(joined(w)).toBe('paper silver moon rise');
    const silver = w.find((x) => x.text.startsWith('silver'))!;
    expect(silver.startMs).toBe(1350);
    expect(silver.endMs).toBe(1400);
    for (let i = 1; i < w.length; i++) expect(w[i].startMs).toBeGreaterThanOrEqual(w[i - 1].endMs);
  });

  it("takes nothing from another song's copy", () => {
    const a = alignWords(
      shown([[1000, 'paper moon rise'], [4000, 'over the lantern sea'], [8000, 'hold the light'], [12000, 'all night long']]),
      copy([[1000, 'tin roof rattle'], [4000, 'under a copper sky'], [8000, 'sing it out'], [12000, 'oh oh oh']]),
    );
    expect(a.words.every((w) => w == null)).toBe(true);
  });
});

describe('asking Unison for word timing', () => {
  const meta: TrackMeta = { id: 'y'.repeat(22), name: 'Paper Moon', artists: ['The Lanterns'], album: 'Night', durationMs: 200_000, isrc: 'QZ1234567890', languages: ['en'], hasLyrics: true };
  const lines = shown([[1000, 'paper moon rise'], [4000, 'over the lantern sea'], [8000, 'hold the light']]);
  const credit = { url: 'https://unison.betterlyrics.org/song/abc', by: 'MoonWriter' };

  beforeEach(() => {
    vi.resetModules();
    installChromeStorage();
  });

  it('lays it onto the lines, credits it, and asks once', async () => {
    const { wordTiming } = await import('../../src/background/lyrics/timing');
    const c = copy([[1000, 'paper moon rise'], [4000, 'over the lantern sea'], [8000, 'hold the light']]);
    const ask = vi.fn(async () => ({ lines: c.lines, synced: true, words: c.words, credit, exact: true, language: 'en' }));
    const r = await wordTiming({ meta, lines }, ask, 1_000);
    expect(r?.credit).toEqual(credit);
    expect(r?.words.map((w) => w.length)).toEqual([3, 4, 3]);
    await wordTiming({ meta, lines }, ask, 2_000);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('has none for a copy timed only line by line, and asks again when Unison was down', async () => {
    const { wordTiming } = await import('../../src/background/lyrics/timing');
    const lineOnly = vi.fn(async () => ({ lines, synced: true, credit, exact: true, language: 'en' }));
    expect(await wordTiming({ meta, lines }, lineOnly, 1_000)).toBeNull();
    const { wordTiming: again } = await import('../../src/background/lyrics/timing');
    const down = vi.fn(async () => { throw new Error('down'); });
    const other = { ...meta, id: 'z'.repeat(22) };
    expect(await again({ meta: other, lines }, down, 1_000)).toBeNull();
    await again({ meta: other, lines }, down, 1_000 + 31 * 60_000);
    expect(down).toHaveBeenCalledTimes(2);
  });
});

describe('the word timing credit in Spotify\'s footer', () => {
  const credit = { url: 'https://unison.betterlyrics.org/song/abc123', by: 'MoonWriter', byUrl: 'https://unison.betterlyrics.org/curator/k1' };
  const view = () => {
    document.body.innerHTML = '<div id="view"><div class="line">one</div><div class="line" id="last">two</div><div id="footer"><p>Lyrics provided by Musixmatch</p></div></div>';
    return [document.getElementById('view')!, document.getElementById('last')!] as const;
  };

  it('follows the footer once, linked, and goes when there is no timing', () => {
    const [v, last] = view();
    creditTiming(v, last, credit);
    creditTiming(v, last, credit);
    const p = v.querySelector('#footer p')!;
    expect(p.textContent).toBe('Lyrics provided by Musixmatch · word timing from Unison · submitted by MoonWriter');
    expect([...p.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([credit.url, credit.byUrl]);
    creditTiming(v, last, null);
    expect(p.textContent).toBe('Lyrics provided by Musixmatch');
  });

  it('is put back when Spotify redraws its footer', () => {
    const [v, last] = view();
    creditTiming(v, last, credit);
    v.querySelector('#footer')!.innerHTML = '<p>Lyrics provided by Musixmatch</p>';
    creditTiming(v, last, credit);
    expect(v.querySelectorAll('[data-sk-timing]')).toHaveLength(1);
  });
});

describe("the copy's own clock, kept", () => {
  it('lines up by the clock difference but keeps the times as the copy has them', () => {
    const lines: [number, string][] = [[1000, 'paper moon rise'], [4000, 'over the lantern sea'], [8000, 'hold the light'], [12000, 'all night long']];
    const a = alignWords(shown(lines), copy(lines.map(([t, s]) => [t + 300, s])), true);
    expect(a.offsetMs).toBe(300);
    expect(a.words.map((w) => w![0].startMs)).toEqual([1300, 4300, 8300, 12300]);
  });
});
