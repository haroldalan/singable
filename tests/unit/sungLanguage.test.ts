// What a Chinese song is sung in decides how its lines are read.
import { describe, expect, it } from 'vitest';
import { sungLanguage } from '../../src/shared/sungLanguage';

describe('the language a song is sung in', () => {
  it('takes Cantonese from the track when the lyrics only say Chinese', () => {
    expect(sungLanguage('zh-Hant', ['yue'])).toBe('yue');
    expect(sungLanguage('zh', ['yue'])).toBe('yue');
    expect(sungLanguage(null, ['yue'])).toBe('yue');
  });
  it('leaves every other tag as it is', () => {
    expect(sungLanguage('zh-Hant', [])).toBe('zh-Hant');
    expect(sungLanguage('ja', ['yue'])).toBe('ja');
    expect(sungLanguage('ko', ['ko'])).toBe('ko');
    expect(sungLanguage('zh-Hans', undefined)).toBe('zh-Hans');
  });
});
