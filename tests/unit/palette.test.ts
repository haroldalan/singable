// @vitest-environment happy-dom
// The song's colours (src/shared/palette.ts): read from Spotify's page, kept readable, and the
// popup's colours made from them.
import { describe, expect, it } from 'vitest';
import { contrast, coverPalette, iconPalette, luminance, parseColour, readable, songAccent, themeVars } from '../../src/shared/palette';
import { lyricColours } from '../../src/content/colours';

describe('parseColour', () => {
  it('reads the forms Spotify and CSS use', () => {
    expect(parseColour('rgba(70, 49, 0, 1)')).toEqual([70, 49, 0]);
    expect(parseColour('rgb(228,203,139)')).toEqual([228, 203, 139]);
    expect(parseColour('#fff')).toEqual([255, 255, 255]);
    expect(parseColour('#121212')).toEqual([18, 18, 18]);
    expect(parseColour('var(--x)')).toBeNull();
  });
});

describe('readable', () => {
  it("keeps Spotify's pair when it already reads well", () => {
    expect(readable('rgba(70, 49, 0, 1)', 'rgba(228, 203, 139, 1)')).toEqual({ ground: '#463100', mark: '#e4cb8b' });
  });
  it('moves a faint line colour further from its ground on its own side, never through it', () => {
    const p = readable('#404040', '#606060')!;
    expect(contrast(parseColour(p.ground)!, parseColour(p.mark)!)).toBeGreaterThanOrEqual(4.5);
    expect(luminance(parseColour(p.mark)!)).toBeGreaterThan(luminance(parseColour('#404040')!));
    const dark = readable('#e8e8e8', '#c8c8c8')!; // dark text on a light ground stays darker
    expect(contrast(parseColour(dark.ground)!, parseColour(dark.mark)!)).toBeGreaterThanOrEqual(4.5);
    expect(luminance(parseColour(dark.mark)!)).toBeLessThan(luminance(parseColour('#e8e8e8')!));
  });
});

const SURFACES = { dark: ['#121212', '#2e2e2e'], light: ['#ffffff', '#e6e6e6'] };
/** Spotify-style pairs, including the hard ones: light grounds with dark lines, yellow, pastel, grey, near-black. */
const SONGS: [string, string][] = [
  ['#463100', '#e4cb8b'], ['#650000', '#ffbdb5'], ['#f0d060', '#3a2e00'], ['#f2ece0', '#5a4a20'],
  ['#ff9ec7', '#000000'], ['#1d3fa0', '#ffe34d'], ['#cfe6ff', '#2d4b6e'], ['#e8115b', '#ffffff'], ['#347bad', '#000000'],
];

describe('themeVars', () => {
  const fa = { ground: '#463100', mark: '#e4cb8b' };
  it('leaves the neutral popup as it is with no song', () => {
    expect(themeVars(null, true)).toEqual({});
    expect(themeVars(null, false)).toEqual({});
  });
  it("dark mode: the song's light colour as the accent, a deep shade of its hue as the wash", () => {
    const v = themeVars(fa, true);
    expect(v['--accent']).toBe('#e4cb8b');
    expect(v['--on-accent']).toBe('#121212');
    expect(luminance(parseColour(v['--wash'])!)).toBeLessThan(0.05);
  });
  it('light mode: the deep colour as the accent, white on it, a pale wash', () => {
    const v = themeVars(fa, false);
    expect(v['--accent']).toBe('#463100');
    expect(v['--on-accent']).toBe('#ffffff');
    expect(contrast(parseColour(v['--wash'])!, [255, 255, 255])).toBeLessThan(1.25);
  });
  it('a grey song keeps the neutral accent (a grey one would look switched off)', () => {
    expect(themeVars({ ground: '#404040', mark: '#c0c0c0' }, true)).toEqual({});
    expect(themeVars({ ground: '#0a0a0a', mark: '#e0e0e0' }, false)).toEqual({});
    expect(iconPalette({ ground: '#404040', mark: '#c0c0c0' }).mark).toBe('#ffffff');
  });
  it('every accent has colour and reads on every surface it is drawn on, its text on it too', () => {
    for (const [ground, mark] of SONGS) {
      for (const dark of [true, false]) {
        const v = themeVars({ ground, mark }, dark);
        const a = parseColour(v['--accent'])!;
        expect(Math.max(...a) - Math.min(...a), `${ground}/${mark} ${dark}`).toBeGreaterThan(20);
        for (const s of SURFACES[dark ? 'dark' : 'light']) expect(contrast(a, parseColour(s)!), `${ground}/${mark} on ${s}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(a, parseColour(v['--on-accent'])!)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(a, parseColour(v['--wash'])!)).toBeGreaterThanOrEqual(3);
      }
    }
  });
  it('holds for many colours, rounded as drawn', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const hexOf = () => '#' + [0, 0, 0].map(() => Math.floor(rnd() * 256).toString(16).padStart(2, '0')).join('');
    for (let i = 0; i < 3000; i++) {
      const p = { ground: hexOf(), mark: hexOf() };
      for (const dark of [true, false]) {
        const accent = songAccent(p, dark);
        if (!accent) continue;
        for (const s of SURFACES[dark ? 'dark' : 'light']) expect(contrast(parseColour(accent)!, parseColour(s)!)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('iconPalette', () => {
  it("keeps the neutral tile and draws the line in the song's colour", () => {
    expect(iconPalette({ ground: '#650000', mark: '#ffbdb5' })).toEqual({ ground: '#121212', mark: '#ffbdb5' });
  });
});

describe('coverPalette', () => {
  const fill = (...cols: number[][]) => cols.flatMap((c) => Array.from({ length: (24 * 24) / cols.length }, () => [...c, 255])).flat();
  it('a colourful cover: a dark ground and a light line colour of its hue, readable', () => {
    const p = coverPalette(fill([200, 30, 40]));
    const [g, m] = [parseColour(p.ground)!, parseColour(p.mark)!];
    expect(g[0]).toBeGreaterThan(g[1]); // red
    expect(contrast(g, m)).toBeGreaterThanOrEqual(4.5);
  });
  it('a grey cover: greys', () => {
    expect(coverPalette(fill([120, 120, 120]))).toEqual({ ground: '#2a2a2a', mark: '#d6d6d6' });
  });
  it("two colours: one of them, never a colour that isn't on the cover", () => {
    const [r, g, b] = parseColour(coverPalette(fill([220, 20, 30], [20, 40, 220])).ground)!;
    expect(r > g && r > b ? 'red' : b > r && b > g ? 'blue' : 'other').not.toBe('other');
    expect(Math.abs(r - b)).toBeGreaterThan(20); // not violet
  });
});

describe('lyricColours', () => {
  it("reads the colours Spotify sets on its lyrics view", () => {
    document.body.innerHTML = '<div style="--lyrics-color-active: rgba(255, 255, 255, 1); --lyrics-color-inactive: rgba(228, 203, 139, 1); --lyrics-color-background: rgba(70, 49, 0, 1);"></div>';
    expect(lyricColours(document)).toEqual({ ground: '#463100', mark: '#e4cb8b' });
  });
  it('none without the lyrics view', () => {
    document.body.innerHTML = '<div></div>';
    expect(lyricColours(document)).toBeNull();
  });
});
