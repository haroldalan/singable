// The Latin words of a mixed line, put back as written in the romanized line.
import { describe, expect, it } from 'vitest';
import { keepLatin } from '../../src/background/text/romanize';

describe('Latin words kept as written', () => {
  it('puts back a word as a whole word only, never inside a romanized one', () => {
    // An English "I" in a Japanese or Korean line: "shisen" and "geogi" keep their small i.
    expect(keepLatin('I 視線', 'i shisen')).toBe('I shisen');
    expect(keepLatin('거기 I', 'geogi i')).toBe('geogi I');
    expect(keepLatin('視線 I', 'shisen')).toBe('shisen');
  });

  it('keeps the case of words an engine lowercased', () => {
    expect(keepLatin('Baby 사랑해', 'baby saranghae')).toBe('Baby saranghae');
    expect(keepLatin('OK 大丈夫 OK', 'ok daijoubu ok')).toBe('OK daijoubu OK');
  });
});
