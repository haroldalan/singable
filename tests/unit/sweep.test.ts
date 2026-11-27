// @vitest-environment happy-dom
// The word sweep holds while the song is paused: the player bar's time stands still.
import { describe, expect, it, vi } from 'vitest';
import { pauseSweep } from '../../src/content/sweep';

describe('the sweep while paused', () => {
  it('holds when the player bar\'s time stands still, and runs while it moves', () => {
    vi.useFakeTimers();
    const now = vi.spyOn(performance, 'now');
    document.body.innerHTML = '<div data-testid="playback-position">0:40</div><div id="line" data-sk-sweep="a"></div>';
    const time = document.querySelector('[data-testid="playback-position"]')!;
    const line = document.getElementById('line')!;
    // Reopened while paused: the time hasn't moved since it was first seen.
    now.mockReturnValue(1000);
    pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(true);
    // Playing: the time moves.
    now.mockReturnValue(5000);
    time.textContent = '0:41';
    pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(false);
    // A seek while paused jumps the time: no sign of playing.
    now.mockReturnValue(5500);
    time.textContent = '1:30';
    pauseSweep(document, line);
    time.textContent = '0:41';
    // Paused again: still for more than 1.3 s.
    now.mockReturnValue(6500);
    vi.advanceTimersByTime(400);
    expect(line.hasAttribute('data-sk-paused')).toBe(true);
    // Once seen playing with its button reading "Pause", a changed label is a pause at once.
    document.body.insertAdjacentHTML('beforeend', '<button data-testid="control-button-playpause" aria-label="Pause"></button>');
    const button = document.querySelector('[data-testid="control-button-playpause"]')!;
    now.mockReturnValue(7000);
    time.textContent = '0:42';
    pauseSweep(document, line);
    now.mockReturnValue(9000);
    time.textContent = '0:43';
    pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(false);
    // Paused: the label changes, and Spotify sets the time once more as it does.
    button.setAttribute('aria-label', 'Play');
    time.textContent = '0:44';
    now.mockReturnValue(9100);
    pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(true);
    now.mockRestore();
    vi.useRealTimers();
  });
});

describe("the sweep by the song's clock", () => {
  it('says when to put the fill on the clock: played, paused, or moved', async () => {
    vi.resetModules();
    const { setClock } = await import('../../src/content/sweep');
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    expect(setClock({ ms: 10_000, playing: true, rate: 1, at: 100_000 })).toBe(true);
    // A time update where it was heading: nothing to do.
    now.mockReturnValue(100_250);
    expect(setClock({ ms: 10_250, playing: true, rate: 1, at: 100_250 })).toBe(false);
    // A seek.
    now.mockReturnValue(100_500);
    expect(setClock({ ms: 60_000, playing: true, rate: 1, at: 100_500 })).toBe(true);
    // Paused.
    expect(setClock({ ms: 60_000, playing: false, rate: 1, at: 100_500 })).toBe(true);
    now.mockRestore();
  });

  it('holds and runs by the clock at once, and stops trusting a pause the player bar disagrees with', async () => {
    vi.resetModules();
    const { setClock, pauseSweep, pauseState } = await import('../../src/content/sweep');
    vi.useFakeTimers();
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    document.body.innerHTML = '<div data-testid="playback-position">0:40</div><button data-testid="control-button-playpause" aria-label="Pause"></button><div id="line" data-sk-sweep="a"></div>';
    const line = document.getElementById('line')!;
    setClock({ ms: 40_200, playing: false, rate: 1, at: 100_000 });
    pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(true);
    setClock({ ms: 40_200, playing: true, rate: 1, at: 100_000 });
    pauseSweep(document, line);
    expect(line.hasAttribute('data-sk-paused')).toBe(false);
    // Paused here, but the song goes on elsewhere (the player bar has moved on): the clock is
    // set aside for the player bar and the play button.
    setClock({ ms: 40_200, playing: false, rate: 1, at: 100_000 });
    expect(pauseState().clock).toBe(40_200);
    document.querySelector('[data-testid="playback-position"]')!.textContent = '1:15';
    expect(pauseState().clock).toBeNull();
    // A clock that went quiet while playing is set aside too.
    setClock({ ms: 75_000, playing: true, rate: 1, at: 100_000 });
    now.mockReturnValue(103_000);
    expect(pauseState().clock).toBeNull();
    now.mockRestore();
    vi.useRealTimers();
  });
});
