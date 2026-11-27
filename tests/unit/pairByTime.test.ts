// Spotify's romanized line for each line of a restored copy with its own timing.
import { describe, expect, it } from 'vitest';
import { pairByTime } from '../../src/shared/pairByTime';

const line = (startMs: number, text: string) => ({ startMs, text });

describe('pairing by start time', () => {
  it('takes the line that starts closest, within 1.5 s, each once', () => {
    const ours = [line(1000, 'ஒன்று'), line(4100, 'இரண்டு'), line(9000, 'மூன்று'), line(9200, 'நான்கு')];
    expect(pairByTime(ours, ['onnu', 'rendu', 'moonu'], [1200, 4000, 9100])).toEqual(['onnu', 'rendu', 'moonu', '']);
  });
  it('pairs nothing when a side is unsynced, or nothing is near', () => {
    expect(pairByTime([line(0, 'ஒன்று')], ['onnu'], [0])).toEqual(['']);
    expect(pairByTime([line(1000, 'ஒன்று')], ['onnu'], [5000])).toEqual(['']);
  });
});
