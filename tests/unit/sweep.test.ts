// @vitest-environment happy-dom
// The word sweep runs by the song's own clock (the media element playing it), and only by it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

let mod: typeof import('../../src/content/sweep');
beforeEach(async () => {
  vi.resetModules();
  mod = await import('../../src/content/sweep');
});

describe("the sweep by the song's clock", () => {
  it('says when to put the fill on the clock: played, paused, or moved', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    expect(mod.setClock({ ms: 10_000, playing: true, rate: 1, at: 100_000 })).toBe(true);
    // A time update where it was heading: nothing to do.
    now.mockReturnValue(100_250);
    expect(mod.setClock({ ms: 10_250, playing: true, rate: 1, at: 100_250 })).toBe(false);
    // A seek.
    now.mockReturnValue(100_500);
    expect(mod.setClock({ ms: 60_000, playing: true, rate: 1, at: 100_500 })).toBe(true);
    // Paused.
    expect(mod.setClock({ ms: 60_000, playing: false, rate: 1, at: 100_500 })).toBe(true);
    now.mockRestore();
  });

  it('holds and runs by the clock at once, and does nothing without one', () => {
    vi.useFakeTimers();
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    document.body.innerHTML = '<div data-testid="playback-position">0:40</div><div id="line" data-sk-sweep="a"></div>';
    const line = document.getElementById('line')!;
    // No clock yet (not played since the page loaded): left alone.
    mod.pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(false);
    mod.setClock({ ms: 40_200, playing: false, rate: 1, at: 100_000 });
    mod.pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(true);
    mod.setClock({ ms: 40_200, playing: true, rate: 1, at: 100_000 });
    mod.pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(false);
    now.mockRestore();
    vi.useRealTimers();
  });

  it("isn't trusted when the song goes on elsewhere, or goes quiet while playing", () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    document.body.innerHTML = '<div data-testid="playback-position">0:40</div>';
    mod.setClock({ ms: 40_200, playing: false, rate: 1, at: 100_000 });
    expect(mod.pauseState().clock).toBe(40_200);
    // Paused here, but the player bar has moved on (the song plays on another device).
    document.querySelector('[data-testid="playback-position"]')!.textContent = '1:15';
    expect(mod.pauseState().clock).toBeNull();
    // Playing, then nothing heard from the clock for 3 s.
    mod.setClock({ ms: 75_000, playing: true, rate: 1, at: 100_000 });
    now.mockReturnValue(100_500);
    expect(mod.clockMs(document)).toBe(75_500);
    now.mockReturnValue(103_000);
    expect(mod.clockMs(document)).toBeNull();
    now.mockRestore();
  });
});

describe('a clock that moves in steps (Firefox)', () => {
  it('takes the freshest of its recent readings while playing on', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    // True time: 10 000 ms at 100 000. Readings up to 40 ms old.
    mod.setClock({ ms: 10_000, playing: true, rate: 1, at: 100_000 });
    now.mockReturnValue(100_250);
    expect(mod.setClock({ ms: 10_215, playing: true, rate: 1, at: 100_250 })).toBe(false);
    now.mockReturnValue(100_500);
    mod.setClock({ ms: 10_470, playing: true, rate: 1, at: 100_500 });
    now.mockReturnValue(100_600);
    expect(mod.clockMs()).toBe(10_600);
    // A pause starts afresh.
    mod.setClock({ ms: 10_600, playing: false, rate: 1, at: 100_600 });
    mod.setClock({ ms: 10_590, playing: true, rate: 1, at: 100_600 });
    expect(mod.clockMs()).toBe(10_590);
    now.mockRestore();
  });
});

describe('a clock that loses time (a hiccup)', () => {
  it('drops readings that run ahead of the newest by more than a step', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    mod.setClock({ ms: 10_000, playing: true, rate: 1, at: 100_000 });
    // 500 ms later the song has moved on only 430 ms.
    now.mockReturnValue(100_500);
    mod.setClock({ ms: 10_430, playing: true, rate: 1, at: 100_500 });
    now.mockReturnValue(100_600);
    expect(mod.clockMs()).toBe(10_530);
    now.mockRestore();
  });
});

describe('the fill on a line that reads right to left', () => {
  /** The mask of Spotify's own text of a line, laid out as one row 300 px wide. */
  function maskFor(text: string, dir?: 'rtl') {
    document.body.innerHTML = `<div style="width:600px"><div data-testid="lyrics-line"${dir ? ` style="direction:${dir}"` : ''}><div>${text}</div></div></div>`;
    const el = document.querySelector<HTMLElement>('[data-testid="lyrics-line"]')!;
    const rects = vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([{ left: 0, top: 0, width: 300, height: 40 }] as unknown as DOMRectList);
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 600, height: 40, right: 600, bottom: 40 } as DOMRect);
    mod.sweep(document, { el, text, startMs: 0, nextStartMs: 3000, words: [{ startMs: 0, endMs: 1000, text: 'a' }, { startMs: 1000, endMs: 2000, text: 'b' }] }, null);
    rects.mockRestore();
    box.mockRestore();
    return el.style.getPropertyValue('--sk-sweep-img-c');
  }

  it('fills an Arabic or Hebrew line from the right, where it starts', () => {
    // Made-up lines.
    expect(maskFor('يا نور العين')).toMatch(/^linear-gradient\(270deg, #000 /);
    expect(maskFor('את האור שלי')).toMatch(/^linear-gradient\(270deg, #000 /);
    expect(maskFor('light of my eyes', 'rtl')).toMatch(/^linear-gradient\(270deg, #000 /);
  });

  it('fills other lines from the left, as before', () => {
    expect(maskFor('light of my eyes')).toMatch(/^linear-gradient\(90deg, #000 /);
    expect(maskFor('"Ya nour el ein"')).toMatch(/^linear-gradient\(90deg, #000 /);
  });
});
