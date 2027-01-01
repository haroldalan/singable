import { describe, expect, it } from 'vitest';
import { decoration } from '../../src/content/decorate';
import { LineStore } from '../../src/content/lineStore';
import { hasTranslit } from '../../src/shared/languages';
import { defaults, settingsFrom } from '../../src/shared/settings';

const s = settingsFrom({ mode: 'translated', targetLang: 'en', extraLangs: ['hi'], translitLangs: ['hi'] });

describe('multiple languages', () => {
  it('cleans the stored choices', () => {
    const got = settingsFrom({ targetLang: 'en', extraLangs: ['en', 'hi', 'hi', 'xx', 'ko', 'fr'], translitLangs: ['ko', 'ja'] });
    expect([got.extraLangs, got.translitLangs]).toEqual([['hi', 'ko'], ['ko']]);
    expect(defaults().extraLangs).toEqual([]);
  });
  it('knows which languages transliterate', () => {
    expect(['hi', 'ja', 'ru', 'iw', 'zh-TW'].every(hasTranslit)).toBe(true);
    expect(['en', 'es', 'vi', 'sw'].some(hasTranslit)).toBe(false);
  });
  it('stacks the other languages beneath the main translation', () => {
    const d = decoration('사랑해', { translated: { en: 'I love you', hi: 'मैं तुमसे प्यार करता हूँ' }, translit: { hi: 'main tumse pyar karta hun' } }, s);
    expect(d).toMatchObject({ a: 'I love you', b: 'मैं तुमसे प्यार करता हूँ\nmain tumse pyar karta hun', big: 'a', hide: false });
  });
  it('asks for each language, then its transliteration', async () => {
    const asked: string[] = [];
    const store = new LineStore(async (r) => {
      asked.push(r.romanize && !r.translateTo ? `latin:${r.language}` : `tr:${r.translateTo}`);
      return {
        script: 'Kore',
        romanized: r.romanize ? r.lines.map(() => 'latin') : null,
        translated: r.translateTo ? r.lines.map(() => `${r.translateTo} line`) : null,
      };
    }, s);
    const song = store.addSong(['사랑해'], 'ko');
    store.touch(song, true);
    await new Promise((r) => setTimeout(r, 20));
    expect(asked).toEqual(expect.arrayContaining(['tr:en', 'tr:hi', 'latin:hi']));
    expect(store.resolve(song, '사랑해')!.info.translit).toEqual({ hi: 'latin' });
  });
});
