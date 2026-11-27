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
