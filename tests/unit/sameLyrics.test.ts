// Two copies of a song's words, compared whole. Lines here are made up, never a song's lyrics.
import { describe, expect, it } from 'vitest';
import { lyricsOverlap, sameLyrics } from '../../src/shared/sameLyrics';

const A = [
  'The lamp by the harbour is lit again tonight',
  'Paper boats are leaving for the other side',
  'I counted every window on the hill',
  'And none of them was yours',
  'So I walked the long road home in the rain',
  'With a pocket full of borrowed tunes',
];
const B = [
  'Grandmother kept her buttons in a biscuit tin',
  'Red ones for the winter, blue ones for the spring',
  'We sorted them by colour on the kitchen floor',
  'Until the kettle sang',
  'Nobody remembers where the tin has gone',
  'But I still hear the rattle in my sleep',
];

describe('the same lyrics', () => {
  it('are the same whatever the case, punctuation and line breaks', () => {
    const copy = [`${A[0]}, ${A[1].toLowerCase()}`, A[2].toUpperCase(), `${A[3]}!`, A[4], A[5]];
    expect(sameLyrics(A, copy)).toBe(true);
  });

  it('are the same with a chorus written once or every time, or a line missing', () => {
    expect(sameLyrics([...A, ...A.slice(2, 4)], A)).toBe(true);
    expect(sameLyrics(A, A.slice(0, 5))).toBe(true);
  });

  it('are not another song, even one sharing a line', () => {
    expect(sameLyrics(A, B)).toBe(false);
    expect(sameLyrics(A, [...B, A[3]])).toBe(false);
    expect(lyricsOverlap(A, B).cover).toBeLessThan(0.2);
  });

  it('are not a copy with far more in it (a medley, another version)', () => {
    expect(sameLyrics(A, [...A, ...B, ...B.map((l) => `${l} once more for the road`)])).toBe(false);
  });

  it('cannot be told from a few words', () => {
    expect(sameLyrics(['la la la'], ['la la la'])).toBe(false);
    expect(sameLyrics([], [])).toBe(false);
  });

  it('are compared in any script', () => {
    const hi = ['नदी के किनारे एक पुराना घर था', 'उसकी खिड़की से चाँद दिखता था', 'हम वहाँ हर शाम बैठा करते थे', 'और कहानियाँ सुना करते थे'];
    expect(sameLyrics(hi, [hi[0] + ' ' + hi[1], hi[2], hi[3]])).toBe(true);
    expect(sameLyrics(hi, ['बाज़ार में आज बहुत भीड़ है', 'सब लोग त्योहार की तैयारी में हैं', 'मिठाई की दुकान पर लंबी कतार है', 'बच्चे पतंग उड़ा रहे हैं'])).toBe(false);
  });
});
