// How long a line without word times takes to sing. Lines here are made up.
import { describe, expect, it } from 'vitest';
import { sungFor, syllables } from '../../src/content/sweepMath';

describe('how long a line takes to sing', () => {
  it('about four syllables a second, never past the next line', () => {
    expect(syllables('paper moon rise')).toBe(4);
    expect(syllables('사랑해요')).toBe(4);
    expect(sungFor('paper moon rise', 10_000)).toBe(1300);
    expect(sungFor('paper moon rise', 1000)).toBe(850);
  });
});
