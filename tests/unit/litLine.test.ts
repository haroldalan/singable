// @vitest-environment happy-dom
// The line lit by the song's clock (litLine.ts). Lines here are made up.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIT_ATTR } from '../../src/content/litLine';

let mod: typeof import('../../src/content/litLine');
beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  mod = await import('../../src/content/litLine');
});

const LINES = ['paper moon rise', 'over the lantern sea', 'paper moon rise', 'hold the light', 'all night long', 'sing it out'];
const STYLE = '<style>.past { color: rgb(1, 1, 1); opacity: 0.5; } .now { color: rgb(255, 255, 255); opacity: 1; } .next { color: rgb(9, 9, 9); opacity: 1; }</style>';

/** Spotify's view: lines before the lit one "past", the lit one "now", the rest "next" (one class each, as Spotify does). */
function view(spotifyLit: number, lines = LINES): HTMLElement[] {
  document.head.innerHTML = STYLE;
  document.body.innerHTML = lines.map((t, i) => `<div data-testid="lyrics-line" class="line ${i < spotifyLit ? 'past' : i === spotifyLit ? 'now' : 'next'}"><div>${t}</div></div>`).join('');
  return [...document.querySelectorAll<HTMLElement>('[data-testid="lyrics-line"]')];
}
const starts = [1000, 4000, 8000, 12000, 16000, 20000];
const states = (els: HTMLElement[]) => els.map((e) => e.getAttribute(LIT_ATTR) ?? '-');
const light = (els: HTMLElement[], nowMs: number | null, lines = LINES, st = starts) => mod.lightLines(document, els, mod.placeLines(els, lines), st, nowMs, 130);

describe("the line lit by the song's clock", () => {
  it('places the lines on screen in the lyrics, in order, repeats included', () => {
    const els = view(0);
    els[4].remove();
    expect(mod.placeLines([...document.querySelectorAll('[data-testid="lyrics-line"]')], LINES)).toEqual([0, 1, 2, 3, 5]);
  });

  it("gives every line the look of where the song really is, in Spotify's own looks", () => {
    let els = view(2);
    // The song reaches line 3 (less the lead) while Spotify still lights line 2.
    const lit = light(els, 11_900);
    expect(lit?.j).toBe(3);
    expect(states(els)).toEqual(['past', 'past', 'past', 'now', 'next', 'next']);
    expect(document.documentElement.style.getPropertyValue('--sk-lit-now-color')).toBe('rgb(255, 255, 255)');
    expect(document.documentElement.style.getPropertyValue('--sk-lit-past-opacity')).toBe('0.5');
    // Spotify lights line 4 while the song is still on line 3: the same.
    els = view(4);
    light(els, 13_000);
    expect(states(els)).toEqual(['past', 'past', 'past', 'now', 'next', 'next']);
    // No clock: every line as Spotify has it.
    light(els, null);
    expect(states(els).every((s) => s === '-')).toBe(true);
  });

  it("borrows the coming look early in a song, before Spotify's sung look is known", () => {
    const els = view(0);
    light(els, 4_000);
    expect(states(els)).toEqual(['next', 'now', 'next', 'next', 'next', 'next']);
  });

  it('lights nothing before the first line, and lets go of every line', () => {
    const els = view(1);
    expect(light(els, 200)).toBeNull();
    expect(states(els).every((s) => s === 'next')).toBe(true);
    mod.unlight(document);
    expect(states(els).every((s) => s === '-')).toBe(true);
  });
});

describe('an instrumental break', () => {
  it('leaves the "♪" line to Spotify and gives the line before it the sung look', () => {
    const lines = ['paper moon rise', '♪', 'over the lantern sea', 'hold the light', 'all night long'];
    const st = [1000, 4000, 12000, 16000, 20000];
    view(2, lines); // Spotify's classes learned
    let els = view(2, lines);
    light(els, 12_500, lines, st);
    els = view(0, lines); // Spotify still lights line 0 in the break
    const lit = light(els, 5_000, lines, st);
    expect(lit?.j).toBe(1);
    expect(states(els)).toEqual(['past', '-', 'next', 'next', 'next']);
  });
});

describe("Spotify's classes, remembered", () => {
  it('lights the first line of the first song after a reload, before Spotify has lit any', async () => {
    let els = view(2);
    light(els, 9_000);
    // Reloaded: the module starts again; the page's storage remembers the classes.
    vi.resetModules();
    mod = await import('../../src/content/litLine');
    els = view(-1); // nothing lit by Spotify yet: every line "next"
    light(els, 1_000);
    expect(states(els)).toEqual(['now', 'next', 'next', 'next', 'next', 'next']);
  });
});

describe('lines that are not the lyrics timed', () => {
  it("leaves Spotify's highlight when no line on screen is one of the song's (a late copy laid over them)", () => {
    // The song's lines are lit by the clock first; then the list on screen is another (the
    // next song's sliding in, or the same song's lines with a copy in their own script over them).
    let els = view(2);
    light(els, 11_900);
    expect(states(els)).toEqual(['past', 'past', 'past', 'now', 'next', 'next']);
    const other = ['rain on the river', 'carry me home', 'rain on the river', 'all the way', 'slow and low', 'one more time'];
    els = view(2, other);
    els.forEach((e) => e.setAttribute(LIT_ATTR, 'past'));
    expect(light(els, 11_900)).toBeNull();
    expect(states(els)).toEqual(['-', '-', '-', '-', '-', '-']);
    // Most of the lines found: lit by the clock as before.
    els = view(2, [...LINES.slice(0, 4), ...other.slice(4)]);
    light(els, 11_900);
    expect(states(els).some((s) => s !== '-')).toBe(true);
  });

  it("leaves the last song's list, sliding out at a song change, as Spotify has it", () => {
    // Two lists on screen, as Spotify has them for most of a second: the last song's (its line
    // lit by Spotify) and this song's, just started (its clock before the first line).
    // A line of the last song's is one of this song's too.
    const last = ['rain on the river', 'carry me home', 'all the way', 'hold the light', 'one more time'];
    const list = (lines: string[], lit: number) => `<div>${lines.map((t, i) => `<div data-testid="lyrics-line" class="line ${i < lit ? 'past' : i === lit ? 'now' : 'next'}"><div>${t}</div></div>`).join('')}</div>`;
    document.head.innerHTML = STYLE;
    document.body.innerHTML = list(last, 1) + list(LINES, -1);
    const els = [...document.querySelectorAll<HTMLElement>('[data-testid="lyrics-line"]')];
    light(els, 300);
    expect(states(els)).toEqual(['-', '-', '-', '-', '-', 'next', 'next', 'next', 'next', 'next', 'next']);
    // Once this song is under way, its lines are lit by the clock; the other list still isn't,
    // its line found in this song's lyrics included.
    light(els, 12_500);
    expect(states(els)).toEqual(['-', '-', '-', '-', '-', 'past', 'past', 'past', 'now', 'next', 'next']);
  });
});
