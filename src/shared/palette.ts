// A song's colours, and the touch of them the popup and the toolbar icon take. Spotify colours
// each song's lyrics from its cover: a ground and the colour of the lines. The popup stays
// neutral (near-black in dark mode, white in light mode) and takes from the song only its accent
// (the chosen mode, the switches, the mark) and a faint wash at the top; the toolbar icon keeps
// its neutral tile and draws its line in the song's colour. Each is checked to read on the
// neutral it sits on. No song: neutral alone.

/** Two colours, as "#rrggbb": the ground, and the colour drawn on it. */
export interface Palette {
  ground: string;
  mark: string;
}

/** storage.session key of a Spotify tab's song colours (written by the background, read by the popup). */
export const coloursKey = (tabId: number) => `colours:${tabId}`;

/** No song: Spotify's own near-black and white. */
export const NEUTRAL: Palette = { ground: '#121212', mark: '#ffffff' };

type RGB = [number, number, number];

/** "#rgb", "#rrggbb", "rgb(…)" or "rgba(…)" (alpha ignored); null for anything else. */
export function parseColour(s: string | null | undefined): RGB | null {
  const c = (s ?? '').trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(c);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as RGB;
  m = /^#([0-9a-f]{3})$/.exec(c);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16)) as RGB;
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(c);
  if (m) return [m[1], m[2], m[3]].map((v) => Math.max(0, Math.min(255, Math.round(Number(v))))) as RGB;
  return null;
}

export const hex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** `a` moved `t` (0–1) of the way to `b`. */
const mixRGB = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => v + (b[i] - v) * t) as RGB;

/** WCAG relative luminance. */
export function luminance(c: RGB): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1–21. */
export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

/**
 * A palette made safe to read: the mark pushed toward white or black (whichever the ground is
 * further from) until it stands out at 4.5:1. null when the colours can't be read.
 */
export function readable(ground: string, mark: string): Palette | null {
  const g = parseColour(ground);
  let m = parseColour(mark);
  if (!g || !m) return null;
  const toward = contrast(g, WHITE) >= contrast(g, BLACK) ? WHITE : BLACK;
  for (let i = 0; i < 20 && contrast(g, m) < 4.5; i++) m = mixRGB(m, toward, 0.15);
  return { ground: hex(g), mark: hex(m) };
}

/** The neutral grounds the song's colours sit on (entrypoints/popup/style.css, the icon's tile). */
export const DARK_BASE = '#121212';
export const LIGHT_BASE = '#ffffff';

/** `c` pushed toward `toward` until it reads on `base` at 4.5:1. */
function readOn(c: RGB, base: RGB, toward: RGB): RGB {
  for (let i = 0; i < 20 && contrast(c, base) < 4.5; i++) c = mixRGB(c, toward, 0.15);
  return c;
}

/**
 * The song's accent on a neutral popup: in dark mode its line colour (light), in light mode its
 * ground (deep), each made to read on that neutral. null: no song, the neutral accent.
 */
export function songAccent(p: Palette | null, dark: boolean): string | null {
  const g = parseColour(p?.ground), m = parseColour(p?.mark);
  if (!g || !m) return null;
  return dark ? hex(readOn(m, parseColour(DARK_BASE)!, WHITE)) : hex(readOn(g, parseColour(LIGHT_BASE)!, BLACK));
}

/**
 * The popup's colour settings that follow the song (style.css has the neutral rest): the
 * accent, the text on it, and the wash at the top (the song's ground in dark mode, a pale tint
 * of its line colour in light mode). No song: none, so the neutral ones stand.
 */
export function themeVars(p: Palette | null, dark: boolean): Record<string, string> {
  const accent = songAccent(p, dark);
  if (!accent || !p) return {};
  const a = parseColour(accent)!;
  return {
    '--accent': accent,
    '--on-accent': contrast(a, WHITE) >= contrast(a, BLACK) ? '#ffffff' : DARK_BASE,
    '--wash': dark ? p.ground : hex(mixRGB(parseColour(p.mark)!, WHITE, 0.35)),
  };
}

/** The toolbar icon in a song: the neutral tile, its line in the song's (dark-mode) accent. */
export function iconPalette(p: Palette): Palette {
  return { ground: DARK_BASE, mark: songAccent(p, true) ?? NEUTRAL.mark };
}

/**
 * A palette from a cover's pixels (RGBA, as a canvas gives them), in the manner of Spotify's
 * lyrics: the cover's most colourful hue, as a dark ground and a light line colour.
 */
export function coverPalette(px: Uint8ClampedArray | number[]): Palette {
  let wr = 0, wg = 0, wb = 0, wt = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    // Colourful, not near black or white, counts most.
    const w = ((max - min) / 255) ** 2 * (max > 30 && min < 235 ? 1 : 0.05) + 0.001;
    wr += r * w; wg += g * w; wb += b * w; wt += w;
  }
  const [h, s] = hsl([wr / wt, wg / wt, wb / wt]);
  if (s < 0.08) return { ground: '#2a2a2a', mark: '#d6d6d6' };
  const sat = Math.min(s, 0.75);
  return readable(hex(fromHsl(h, sat, 0.2)), hex(fromHsl(h, Math.min(sat + 0.1, 0.8), 0.78)))!;
}

function hsl([r, g, b]: RGB): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z), min = Math.min(x, y, z), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === x ? ((y - z) / d + (y < z ? 6 : 0)) : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): RGB {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    t = (t + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => v * 255) as RGB;
}
