// The mini player's lines (src/content/mini/lines.ts): shown as the lyrics view shows them, and
// placed by the song's time. Lines here are made up for the tests, never a real song's.
import { describe, expect, it } from 'vitest';
import { decoration } from '../../src/content/decorate';
import { clockText, isWide, letterSizes, betweenSongs, lineAt, litLength, partsOf, sizeFor, songSeen, sungShare } from '../../src/content/mini/lines';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/types';

const ORIGINAL = '오늘 밤 같이 노래해';
const ROM = 'oneul bam gachi noraehae';
const TR = 'Sing with me tonight';
const info = { romanized: ROM, translated: { en: TR } };
const s = (o: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...o });
const parts = (o: Partial<Settings>, aliased = false, text = ORIGINAL) => partsOf(text, decoration(ORIGINAL, info, s(o), aliased));

describe('mini player: the lines, as the lyrics view shows them', () => {
  it('follows the mode chosen on the big screen', () => {
    expect(parts({ mode: 'romanized', twoLines: true })).toEqual({ main: ROM, under: [ORIGINAL] });
    expect(parts({ mode: 'romanized', twoLines: false })).toEqual({ main: ROM, under: [] });
    expect(parts({ mode: 'translated', twoLines: true })).toEqual({ main: TR, under: [ORIGINAL] });
    expect(parts({ mode: 'original', twoLines: true })).toEqual({ main: ORIGINAL, under: [] });
  });

  it('with all three lines on, keeps the lyrics view order beneath: original, romanized, translation', () => {
    expect(parts({ mode: 'romanized', allLines: true })).toEqual({ main: ROM, under: [ORIGINAL, TR] });
    expect(parts({ mode: 'translated', allLines: true })).toEqual({ main: TR, under: [ORIGINAL, ROM] });
    expect(parts({ mode: 'original', allLines: true })).toEqual({ main: ORIGINAL, under: [ROM, TR] });
  });

  it("on a copy put over Spotify's romanized lines, shows ours, with the lines beneath split", () => {
    // Spotify's text on screen is its own romanization; ours is the main line.
    expect(parts({ mode: 'romanized', allLines: true }, true, 'oneul bam gachi norae hae')).toEqual({ main: ROM, under: [ORIGINAL, TR] });
  });

  it("gives a line with right-to-left text its main line's direction, for every part (as the lyrics view)", () => {
    const AR = '\u062a\u0645\u0644\u064a \u0645\u0639\u0627\u0643';
    const arInfo = { romanized: "tamalli ma'ak", translated: { en: 'Always with you' } };
    const ar = (o: Partial<Settings>) => partsOf(AR, decoration(AR, arInfo, s(o), false));
    expect(ar({ mode: 'original', twoLines: true, allLines: true })).toMatchObject({ main: AR, dir: 'rtl' });
    expect(ar({ mode: 'romanized', twoLines: true })).toMatchObject({ main: "tamalli ma'ak", under: [AR], dir: 'ltr' });
    // No right-to-left text: no direction set, the window's own.
    expect(parts({ mode: 'romanized', twoLines: true }).dir).toBeUndefined();
  });

  it('leaves a line without words as it is', () => {
    expect(partsOf('♪', decoration('♪', undefined, s({})))).toEqual({ main: '♪', under: [] });
  });
});

describe('mini player: where the song is', () => {
  const starts = [1000, 4000, 9000];
  it('lights the last line started, a little early, and none before the first', () => {
    expect(lineAt(starts, 500, 130)).toBe(-1);
    expect(lineAt(starts, 880, 130)).toBe(0);
    expect(lineAt(starts, 3869, 130)).toBe(0);
    expect(lineAt(starts, 3870, 130)).toBe(1);
    expect(lineAt(starts, 60000, 130)).toBe(2);
  });

  it("fills a line at its words' pace, each word by its letters, holding between words", () => {
    const words = [
      { startMs: 1000, endMs: 2000, text: 'ab' },
      { startMs: 3000, endMs: 4000, text: 'cdef' },
    ];
    expect(sungShare(words, 900)).toBe(0);
    expect(sungShare(words, 1500)).toBeCloseTo(1 / 6);
    expect(sungShare(words, 2500)).toBeCloseTo(2 / 6);
    expect(sungShare(words, 3500)).toBeCloseTo(4 / 6);
    expect(sungShare(words, 5000)).toBe(1);
  });

  it('lights whole letters only, a Korean syllable never split', () => {
    expect(litLength(ROM, 0)).toBe(0);
    expect(litLength(ROM, 1)).toBe(ROM.length);
    const n = litLength(ORIGINAL, 0.5);
    expect(ORIGINAL.slice(0, n).normalize('NFC')).toBe(ORIGINAL.slice(0, n));
    expect([...ORIGINAL.slice(0, n)].length).toBe(Math.round([...ORIGINAL].length / 2));
  });
});

describe('mini player: its size is the window’s', () => {
  it('is a strip when short, large when big, compact between', () => {
    expect(sizeFor(380, 150)).toBe('strip');
    expect(sizeFor(380, 300)).toBe('compact');
    expect(sizeFor(300, 220)).toBe('compact');
    expect(sizeFor(520, 600)).toBe('large');
    // Tall but narrow: the lines would wrap word by word at large letters.
    expect(sizeFor(360, 600)).toBe('compact');
  });

  it('is wide from 480 px and half as wide again as tall, large or compact, never a strip', () => {
    expect(isWide('compact', 755, 227)).toBe(true);
    expect(isWide('compact', 480, 320)).toBe(true);
    expect(isWide('compact', 600, 400)).toBe(true);
    // Too narrow for a column of lines beside the cover.
    expect(isWide('compact', 470, 260)).toBe(false);
    expect(isWide('compact', 380, 260)).toBe(false);
    // Square-ish: the stack.
    expect(isWide('compact', 480, 400)).toBe(false);
    expect(isWide('large', 760, 760)).toBe(false);
    expect(isWide('large', 1000, 760)).toBe(false);
    expect(isWide('large', 1000, 600)).toBe(true);
    expect(isWide('strip', 1200, 180)).toBe(false);
  });

  it('gives a large wide window letters by its lines’ column, no smaller than a large stack’s', () => {
    expect(letterSizes('large', 1000, 600, true).line).toBe(30);
    expect(letterSizes('large', 760, 480, true).line).toBe(24);
    expect(letterSizes('large', 1600, 900, true).line).toBe(40);
  });

  it('grows the letters with the window, within readable bounds', () => {
    const compact = letterSizes('compact', 380, 300);
    const bigCompact = letterSizes('compact', 600, 400);
    expect(bigCompact.cur).toBeGreaterThan(compact.cur);
    expect(letterSizes('compact', 200, 210).cur).toBe(18);
    expect(letterSizes('large', 2000, 2000).cur).toBe(40);
    // Wide and short: the lines have the whole height, so bigger letters than a tall window's.
    expect(letterSizes('compact', 720, 280, true).line).toBeGreaterThan(letterSizes('compact', 720, 280).line);
    expect(letterSizes('strip', 380, 150).cur).toBeGreaterThanOrEqual(16);
    for (const sz of [compact, bigCompact, letterSizes('large', 520, 600), letterSizes('strip', 300, 120)]) {
      // Every line the same size, as in Spotify's lyrics view (the sung one is told by its colour).
      expect(sz.line).toBe(sz.cur);
      expect(sz.under).toBeLessThan(sz.line);
      expect(sz.under).toBeGreaterThanOrEqual(12);
      expect(sz.line).toBeGreaterThanOrEqual(14);
    }
  });

  it('writes times as Spotify does', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(72_400)).toBe('1:12');
    expect(clockText(204_000)).toBe('3:24');
    // A podcast an hour or more long: hours, as Spotify writes them.
    expect(clockText(7_572_000)).toBe('2:06:12');
    expect(clockText(3_600_000)).toBe('1:00:00');
  });
});

describe('mini player: between songs', () => {
  // Each step: the lines' song, the song's place, the bar's length, the time, a move from the window.
  const run = (steps: [string, number, number | null, number, boolean?][]) => {
    const seen = songSeen();
    return steps.map(([key, pos, dur, now, own]) => betweenSongs(seen, key, pos, dur, now, !!own));
  };

  it("keeps the last song's lines while the bar already shows the next song's length", () => {
    // Song A (3:00) plays; Next: the bar turns to 2:53 and 0:00 before the name; then B's lines come.
    expect(run([['A', 13000, 180000, 0], ['A', 13250, 180000, 250], ['A', 0, 173000, 500], ['A', 0, 173000, 3000],
      ['A', 300, 173000, 6000], ['B', 400, 173000, 6100]])).toEqual([false, false, true, true, true, false]);
  });

  it("keeps them when the song ends and its clock goes back to the start before the bar changes", () => {
    expect(run([['A', 178500, 180000, 0], ['A', 179500, 180000, 250], ['A', 0, 180000, 500], ['A', 0, 173000, 750],
      ['A', 0, 173000, 1500], ['B', 200, 173000, 1700]])).toEqual([false, false, true, true, true, false]);
  });

  it('never waits on the same song from its start (Previous, a seek back)', () => {
    expect(run([['A', 90000, 180000, 0], ['A', 0, 180000, 250], ['A', 100, 180000, 500]])).toEqual([false, false, false]);
  });

  it('on repeat, the same song goes back to its top after 2 s', () => {
    expect(run([['A', 179500, 180000, 0], ['A', 0, 180000, 250], ['A', 1500, 180000, 1750], ['A', 2300, 180000, 2550]]))
      .toEqual([false, true, true, false]);
  });

  it("doesn't wait on a move of the listener's own from the window, from the end to the start", () => {
    expect(run([['A', 179000, 180000, 0], ['A', 0, 180000, 250, true]])).toEqual([false, false]);
  });

  it("takes a new length that stays 2 s, later in a song, as the song's own (Spotify correcting it)", () => {
    expect(run([['A', 60000, 180000, 0], ['A', 60250, 181000, 250], ['A', 61500, 181000, 1500], ['A', 62500, 181000, 2500], ['A', 62750, 181000, 2750]]))
      .toEqual([false, true, true, false, false]);
  });

  it('keeps them when the next length comes before the place goes to 0:00, late in a song (Firefox)', () => {
    // Next at 0:18: the bar shows 2:40 at 0:18, then 0:00, then the next song's lines.
    expect(run([['A', 17000, 173000, 0], ['A', 18000, 160000, 650], ['A', 18200, 160000, 900], ['A', 0, 160000, 1200],
      ['A', 0, 160000, 2900], ['B', 100, 160000, 3100]])).toEqual([false, true, true, true, true, false]);
  });

  it('does not wait when the bar has no length, or on the first song seen', () => {
    expect(run([['A', 0, null, 0], ['A', 100, 180000, 250], ['A', 200, null, 500]])).toEqual([false, false, false]);
  });
});
