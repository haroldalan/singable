// @vitest-environment happy-dom
// The line lit by the song's own clock (litLine.ts). Lines here are made up.
import { describe, expect, it } from 'vitest';
import { LIT_ATTR, lightLines, placeLines, unlight } from '../../src/content/litLine';

const LINES = ['paper moon rise', 'over the lantern sea', 'paper moon rise', 'hold the light', 'all night long', 'sing it out'];

/** Spotify's view: lines before the lit one "past", the lit one "now", the rest "next" (one class each, as Spotify does). */
function view(spotifyLit: number): HTMLElement[] {
  document.head.innerHTML = '<style>.past { color: rgb(1, 1, 1); opacity: 0.5; } .now { color: rgb(255, 255, 255); opacity: 1; } .next { color: rgb(9, 9, 9); opacity: 1; }</style>';
  document.body.innerHTML = LINES.map((t, i) => `<div data-testid="lyrics-line" class="line ${i < spotifyLit ? 'past' : i === spotifyLit ? 'now' : 'next'}"><div>${t}</div></div>`).join('');
  return [...document.querySelectorAll<HTMLElement>('[data-testid="lyrics-line"]')];
}
const starts = [1000, 4000, 8000, 12000, 16000, 20000];
const states = (els: HTMLElement[]) => els.map((e) => e.getAttribute(LIT_ATTR) ?? '-');

describe('the line lit by the song\'s clock', () => {
  it('places the lines on screen in the lyrics, in order, repeats included', () => {
    const els = view(0);
    els[4].remove();
    expect(placeLines([...document.querySelectorAll('[data-testid="lyrics-line"]')], LINES)).toEqual([0, 1, 2, 3, 5]);
  });

  it("lights the line being sung, in Spotify's own looks, where Spotify is behind or ahead", () => {
    // Spotify settled on line 1 for a while: its looks are read.
    let els = view(1);
    lightLines(document, els, placeLines(els, LINES), starts, 5000, 130, 0);
    lightLines(document, els, placeLines(els, LINES), starts, 5000, 130, 1000);
    expect(states(els)).toEqual(['-', '-', '-', '-', '-', '-']);
    // The song reaches line 2 (less the lead) while Spotify still lights line 1.
    const lit = lightLines(document, els, placeLines(els, LINES), starts, 7900, 130, 1100);
    expect(lit?.j).toBe(2);
    // Spotify's look for sung lines isn't known yet (it hasn't lit a line two past one): line 1
    // takes the other unlit look.
    expect(states(els)).toEqual(['-', 'next', 'now', '-', '-', '-']);
    // Once known, its own.
    els = view(3);
    lightLines(document, els, placeLines(els, LINES), starts, 13000, 130, 1110);
    els = view(1);
    lightLines(document, els, placeLines(els, LINES), starts, 7900, 130, 1120);
    expect(states(els)).toEqual(['-', 'past', 'now', '-', '-', '-']);
    expect(document.documentElement.style.getPropertyValue('--sk-lit-now-color')).toBe('rgb(255, 255, 255)');
    // Spotify lights line 3 while the song is still on line 2.
    els = view(3);
    lightLines(document, els, placeLines(els, LINES), starts, 9000, 130, 1200);
    expect(states(els)).toEqual(['-', '-', 'now', 'next', '-', '-']);
    // No clock: every line as Spotify has it.
    lightLines(document, els, placeLines(els, LINES), starts, null, 130, 1300);
    expect(states(els)).toEqual(['-', '-', '-', '-', '-', '-']);
  });

  it('lights nothing before the first line, and lets go of every line', () => {
    const els = view(0);
    expect(lightLines(document, els, placeLines(els, LINES), starts, 200, 130, 0)).toBeNull();
    els[3].setAttribute(LIT_ATTR, 'now');
    unlight(document);
    expect(states(els).every((s) => s === '-')).toBe(true);
  });
});
