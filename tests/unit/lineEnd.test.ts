// A translation keeps a final full stop only when its lyric line has one.
import { describe, expect, it } from 'vitest';
import { matchLineEnd } from '../../src/shared/lineEnd';

describe('the end of a translated line', () => {
  it('drops a full stop the line never had, in any script', () => {
    expect(matchLineEnd('보고 싶어', 'I miss you.')).toBe('I miss you');
    expect(matchLineEnd('nee illaama', 'நீ இல்லாமல்.')).toBe('நீ இல்லாமல்');
    expect(matchLineEnd('दिल', 'हृदय।')).toBe('हृदय');
    expect(matchLineEnd('夢', '梦。')).toBe('梦');
  });

  it('keeps what the line has, and every ellipsis, question and exclamation', () => {
    expect(matchLineEnd('끝이야.', 'It is over.')).toBe('It is over.');
    expect(matchLineEnd('왜?', 'Why?')).toBe('Why?');
    expect(matchLineEnd('기다려', 'Wait...')).toBe('Wait...');
    expect(matchLineEnd('기다려', 'Wait…')).toBe('Wait…');
    expect(matchLineEnd('가자', 'Let’s go!')).toBe('Let’s go!');
    expect(matchLineEnd('Mr. 김', 'Mr. Kim')).toBe('Mr. Kim');
  });
});
