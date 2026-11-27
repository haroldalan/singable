// @vitest-environment happy-dom
// The song's colours (src/shared/palette.ts): read from Spotify's page, kept readable, and the
// popup's colours made from them.
import { describe, expect, it } from 'vitest';
import { DARK_BASE, LIGHT_BASE, contrast, coverPalette, iconPalette, parseColour, readable, songAccent, themeVars } from '../../src/shared/palette';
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
  it('pushes a faint line colour apart from its ground until it reads', () => {
    const p = readable('#404040', '#606060')!;
    expect(contrast(parseColour(p.ground)!, parseColour(p.mark)!)).toBeGreaterThanOrEqual(4.5);
    const light = readable('#e8e8e8', '#c8c8c8')!;
    expect(contrast(parseColour(light.ground)!, parseColour(light.mark)!)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('themeVars', () => {
  const fa = { ground: '#463100', mark: '#e4cb8b' };
  it('leaves the neutral popup as it is with no song', () => {
    expect(themeVars(null, true)).toEqual({});
    expect(themeVars(null, false)).toEqual({});
  });
  it("dark mode: the song's light line colour as the accent, its ground as the wash", () => {
    expect(themeVars(fa, true)).toEqual({ '--accent': '#e4cb8b', '--on-accent': '#121212', '--wash': '#463100' });
  });
  it('light mode: the deep ground as the accent, a pale tint as the wash', () => {
    const v = themeVars(fa, false);
    expect(v['--accent']).toBe('#463100');
    expect(v['--on-accent']).toBe('#ffffff');
    expect(contrast(parseColour(v['--wash'])!, [255, 255, 255])).toBeLessThan(1.6);
  });
  it('every accent reads on its neutral, whatever the song', () => {
    for (const p of [{ ground: '#650000', mark: '#ffbeb2' }, { ground: '#2a2a2a', mark: '#606060' }, { ground: '#d8d0ff', mark: '#f4f0ff' }]) {
      expect(contrast(parseColour(songAccent(p, true))!, parseColour(DARK_BASE)!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parseColour(songAccent(p, false))!, parseColour(LIGHT_BASE)!)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('iconPalette', () => {
  it("keeps the neutral tile and draws the line in the song's colour", () => {
    expect(iconPalette({ ground: '#650000', mark: '#ffbeb2' })).toEqual({ ground: '#121212', mark: '#ffbeb2' });
  });
});

describe('coverPalette', () => {
  const fill = (r: number, g: number, b: number) => Array.from({ length: 24 * 24 }, () => [r, g, b, 255]).flat();
  it("a colourful cover: a dark ground and a light line colour of its hue, readable", () => {
    const p = coverPalette(fill(200, 30, 40));
    const [g, m] = [parseColour(p.ground)!, parseColour(p.mark)!];
    expect(g[0]).toBeGreaterThan(g[1]); // red
    expect(contrast(g, m)).toBeGreaterThanOrEqual(4.5);
  });
  it('a grey cover: greys', () => {
    expect(coverPalette(fill(120, 120, 120))).toEqual({ ground: '#2a2a2a', mark: '#d6d6d6' });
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
