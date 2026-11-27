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
/** Contrast every accent keeps: WCAG's 4.5:1 for text, with room for rounding. */
const TARGET = 4.6;

const round = (c: RGB): RGB => c.map((v) => Math.max(0, Math.min(255, Math.round(v)))) as RGB;
/** How much colour there is, 0 (grey) to 1. */
const chroma = (c: RGB) => (Math.max(...c) - Math.min(...c)) / 255;

/**
 * `c` with its lightness moved (hue and saturation kept) until it reads on every surface at
 * TARGET, lighter or darker. Checked on the rounded colour, as it will be drawn.
 */
function readOn(c: RGB, surfaces: RGB[], lighter: boolean): RGB {
  const [h, s] = hsl(c);
  let l = hsl(c)[2];
  let out = round(c);
  for (let i = 0; i < 60 && surfaces.some((b) => contrast(out, b) < TARGET); i++) {
    l = lighter ? Math.min(1, l + 0.02) : Math.max(0, l - 0.02);
    out = round(fromHsl(h, s, l));
  }
  return out;
}

/**
 * A palette made safe to read: the mark moved further from the ground, on its own side (a light
 * line lighter, a dark line darker; never through the ground), until it reads at TARGET or can
 * go no further. null only when a colour can't be parsed.
 */
export function readable(ground: string, mark: string): Palette | null {
  const g = parseColour(ground);
  const m = parseColour(mark);
  if (!g || !m) return null;
  return { ground: hex(g), mark: hex(readOn(m, [g], luminance(m) >= luminance(g))) };
}

/** The neutral grounds the song's colours sit on (entrypoints/popup/style.css, the icon's tile). */
export const DARK_BASE = '#121212';
export const LIGHT_BASE = '#ffffff';
/** The lightest (dark mode) and darkest (light mode) surface an accent is drawn on in the popup. */
const DARK_SURFACES: RGB[] = [[18, 18, 18], [46, 46, 46]];
const LIGHT_SURFACES: RGB[] = [[255, 255, 255], [230, 230, 230]];
/** Less colour than this reads as grey: the neutral accent instead. */
const GREY = 0.1;

/**
 * The song's accent on a neutral popup. Dark mode starts from the lighter of the song's two
 * colours, light mode from the darker (the one that already sits on that side); if it has
 * hardly any colour, the other one's hue; if neither has, none (the neutral accent: a grey one
 * would look switched off). Only its lightness is moved, until it reads on every surface.
 */
export function songAccent(p: Palette | null, dark: boolean): string | null {
  const g = parseColour(p?.ground), m = parseColour(p?.mark);
  if (!g || !m) return null;
  const [light, deep] = luminance(m) >= luminance(g) ? [m, g] : [g, m];
  const first = dark ? light : deep;
  const other = dark ? deep : light;
  const from = chroma(first) >= GREY ? first : chroma(other) >= GREY ? other : null;
  if (!from) return null;
  return hex(readOn(from, dark ? DARK_SURFACES : LIGHT_SURFACES, dark));
}

/**
 * The popup's colour settings that follow the song (style.css has the neutral rest): the
 * accent, the text on it, and the wash at the top, a deep (dark mode) or pale (light mode)
 * shade of the accent's own hue, so the header stays readable on it. No song, or a grey one:
 * none, so the neutral ones stand.
 */
export function themeVars(p: Palette | null, dark: boolean): Record<string, string> {
  const accent = songAccent(p, dark);
  if (!accent) return {};
  const [h, s] = hsl(parseColour(accent)!);
  return {
    '--accent': accent,
    // The accent reads on the neutral at TARGET, so the neutral reads on the accent too.
    '--on-accent': dark ? DARK_BASE : LIGHT_BASE,
    '--wash': hex(dark ? fromHsl(h, Math.min(s, 0.55), 0.17) : fromHsl(h, Math.min(s, 0.75), 0.92)),
  };
}

/** The toolbar icon in a song: the neutral tile, its line in the song's (dark-mode) accent. */
export function iconPalette(p: Palette): Palette {
  return { ground: DARK_BASE, mark: songAccent(p, true) ?? NEUTRAL.mark };
}

/**
 * A palette from a cover's pixels (RGBA, as a canvas gives them), in the manner of Spotify's
 * lyrics: the cover's main colour as a dark ground and a light line colour. The main colour is
 * the hue most of the cover's colour sits in (a histogram of hues, each pixel counted by how
 * colourful it is), not an average: red and blue make red or blue, never a violet that isn't there.
 */
export function coverPalette(px: Uint8ClampedArray | number[]): Palette {
  const BINS = 24;
  const weight = new Array<number>(BINS).fill(0);
  const sx = new Array<number>(BINS).fill(0), sy = new Array<number>(BINS).fill(0), ss = new Array<number>(BINS).fill(0);
  for (let i = 0; i + 3 < px.length; i += 4) {
    const c: RGB = [px[i], px[i + 1], px[i + 2]];
    const max = Math.max(...c), min = Math.min(...c);
    // Colourful, not near black or white, counts most.
    const w = chroma(c) ** 2 * (max > 30 && min < 235 ? 1 : 0.05);
    if (w <= 0) continue;
    const [h, s] = hsl(c);
    const b = Math.min(BINS - 1, Math.floor(h * BINS));
    weight[b] += w; ss[b] += s * w;
    sx[b] += Math.cos(h * 2 * Math.PI) * w; sy[b] += Math.sin(h * 2 * Math.PI) * w;
  }
  const total = weight.reduce((a, b) => a + b, 0);
  const top = weight.indexOf(Math.max(...weight));
  if (total < 0.5 || ss[top] / weight[top] < 0.08) return { ground: '#2a2a2a', mark: '#d6d6d6' };
  const h = ((Math.atan2(sy[top], sx[top]) / (2 * Math.PI)) + 1) % 1;
  const sat = Math.min(ss[top] / weight[top], 0.75);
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
