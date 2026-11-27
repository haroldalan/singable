// The popup's choices: the language translations go into by default, the listener's own
// languages at the top of the list, the shortcuts in brief, and what the song row says.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeStorage } from '../helpers/chrome';
import { needsRomanizing, shortcutsInBrief, yourLanguages } from '../../entrypoints/popup/lists';
import { intlCode, nativeName } from '../../src/shared/languages';
import { defaultTargetLanguage, targetLanguageOf } from '../../src/shared/settings';
import type { Song } from '../../src/content/lineStore';
import type { TrackMeta } from '../../src/shared/types';

describe('the default translation language', () => {
  it('follows the web content language when it is not English', () => {
    expect(defaultTargetLanguage('pt-BR', 'id')).toBe('pt');
    expect(defaultTargetLanguage('ta-IN', 'en-US')).toBe('ta');
  });
  it('follows the browser\'s own language (the popup\'s) when the content language is English', () => {
    expect(defaultTargetLanguage('en-US', 'id')).toBe('id');
    expect(defaultTargetLanguage('en', 'pt-BR')).toBe('pt');
    expect(defaultTargetLanguage('en-GB', 'zh-TW')).toBe('zh-TW');
  });
  it('stays English when both are English, or the browser\'s language is one Google doesn\'t translate into', () => {
    expect(defaultTargetLanguage('en-US', 'en-GB')).toBe('en');
    expect(defaultTargetLanguage('en-US', 'tlh')).toBe('en');
    expect(defaultTargetLanguage('tlh', 'tlh')).toBe('en');
  });
  it('is English in a test, where there is no browser language', () => {
    expect(defaultTargetLanguage('en-US')).toBe('en');
  });
  it('maps tags to Google\'s codes, or null', () => {
    expect(targetLanguageOf('he-IL')).toBe('iw');
    expect(targetLanguageOf('tlh')).toBeNull();
    expect(targetLanguageOf('')).toBeNull();
  });
});

describe('the language list', () => {
  it('puts the recent choices first, then the browser\'s languages, each once', () => {
    expect(yourLanguages(['ta', 'hi'], ['id', 'en-US', 'en', 'ta-IN'])).toEqual(['ta', 'hi', 'id', 'en']);
    expect(yourLanguages([], ['pt-BR', 'tlh', undefined])).toEqual(['pt']);
  });
  it('shows at most five', () => {
    expect(yourLanguages(['ta', 'hi', 'te', 'pa'], ['id', 'ko'])).toHaveLength(5);
  });
  it('names each language in itself', () => {
    expect(nativeName('ta')).toBe('தமிழ்');
    expect(nativeName('pt')).toBe('Português (Brasil)');
    expect(nativeName('zh-CN')).toBe('简体中文');
    expect(nativeName('iw')).toBe('עברית');
    expect(intlCode('jw')).toBe('jv');
  });
});

describe('recent languages', () => {
  beforeEach(() => {
    vi.resetModules();
    installChromeStorage();
  });
  it('keep the last four, the newest first, and go with Reset data', async () => {
    const { loadRecentLanguages, rememberLanguage, resetSettings } = await import('../../src/shared/settings');
    for (const c of ['ta', 'hi', 'te', 'pa', 'ko', 'hi']) await rememberLanguage(c);
    expect(await loadRecentLanguages()).toEqual(['hi', 'ko', 'pa', 'te']);
    await resetSettings();
    expect(await loadRecentLanguages()).toEqual([]);
  });
  it('keep the language left as well: one set before they were kept stays near the top', async () => {
    const { loadRecentLanguages, rememberLanguage } = await import('../../src/shared/settings');
    // French was set long ago (never chosen from this list); English is chosen now.
    expect(await rememberLanguage('en', 'fr')).toEqual(['en', 'fr']);
    // Back to French, then Tamil: each move keeps the one left right behind.
    await rememberLanguage('fr', 'en');
    expect(await rememberLanguage('ta', 'fr')).toEqual(['ta', 'fr', 'en']);
    // Choosing the language already in use changes nothing but its place.
    expect(await rememberLanguage('ta', 'ta')).toEqual(['ta', 'fr', 'en']);
    expect(await loadRecentLanguages()).toEqual(['ta', 'fr', 'en']);
  });
});

describe('the shortcuts, in brief', () => {
  it('share their modifiers', () => {
    expect(shortcutsInBrief(['Alt+Shift+O', 'Alt+Shift+R', 'Alt+Shift+T'])).toBe('Alt+Shift+O/R/T');
    expect(shortcutsInBrief(['⌥⇧O', '⌥⇧R', '⌥⇧T'])).toBe('⌥⇧O/R/T');
  });
  it('each in full when they differ, or when one is set', () => {
    expect(shortcutsInBrief(['Alt+Shift+O', '', 'Ctrl+Shift+Y'])).toBe('Alt+Shift+O, Ctrl+Shift+Y');
    expect(shortcutsInBrief(['', 'Alt+Shift+R', undefined])).toBe('Alt+Shift+R');
  });
  it('nothing when none is set', () => {
    expect(shortcutsInBrief(['', '', ''])).toBe('');
    expect(shortcutsInBrief([])).toBe('');
  });
});

describe('song titles worth romanizing', () => {
  it('are in another script', () => {
    expect(needsRomanizing('봄날')).toBe(true);
    expect(needsRomanizing('夜に駆ける')).toBe(true);
    expect(needsRomanizing('Spring Day')).toBe(false);
    expect(needsRomanizing('Café 123 ♥')).toBe(false);
  });
});

describe('what the popup says about lyrics shown as they are', () => {
  beforeEach(() => installChromeStorage());
  const song = (lines: string[], language: string | null, extra: Partial<Song> = {}): Song =>
    ({ key: 'k', lines, language, romanized: null, translated: {}, romanizeState: 'no', translateState: {}, ai: {}, aiState: {}, aiGaps: {}, aiLooked: {}, ...extra }) as Song;
  const meta = (languages: string[]): TrackMeta => ({ id: 't', name: 'n', artists: [], album: '', durationMs: 0, languages, hasLyrics: true });
  // Tanglish, in the shape of a Carnatic song's lyrics in English letters.
  const tanglish = ['kurai onrum illai marai moorthy kanna', 'kanna kurai onrum illai govinda'];

  it('lyrics in English letters for a Tamil song are never "already in Tamil"', async () => {
    const { plainStatus } = await import('../../src/content/main');
    expect(plainStatus(song(tanglish, 'ta'), meta(['ta']), 'ta')).toBe('romanized');
    expect(plainStatus(song(tanglish, 'ta'), meta(['ta']), 'en')).toBe('romanized');
    expect(plainStatus(song(tanglish, null), meta(['ta']), 'en')).toBe('romanized');
  });
  it('a Latin-script song is as before', async () => {
    const { plainStatus } = await import('../../src/content/main');
    expect(plainStatus(song(['I walk alone', 'in the city at night'], 'en'), meta(['en']), 'en')).toBe('same');
    expect(plainStatus(song(['te quiero tanto'], 'es'), meta(['es']), 'en')).toBe('latin');
    // English lines, a Korean act's song tagged Korean: not taken for romanized Korean.
    expect(plainStatus(song(['I walk alone', 'in the city at night'], null), meta(['ko']), 'en')).not.toBe('romanized');
    expect(plainStatus(song(['I walk alone', 'in the city at night'], 'ko'), meta(['ko']), 'en')).not.toBe('romanized');
    expect(plainStatus(song(['보고 싶다'], 'ko'), meta(['ko']), 'en')).toBeNull();
  });
  it('who translated: the AI over Google while AI translations are on', async () => {
    const { translatorOf } = await import('../../src/content/main');
    const both = song(['보고 싶다'], 'ko', { translated: { en: ['I miss you'] }, ai: { en: ['I miss you so'] } });
    expect(translatorOf(both, { targetLang: 'en', aiTranslations: true })).toBe('ai');
    expect(translatorOf(both, { targetLang: 'en', aiTranslations: false })).toBe('google');
    expect(translatorOf({ ...both, aiFrom: { en: 3 } }, { targetLang: 'en', aiTranslations: true })).toBe('both');
    expect(translatorOf(both, { targetLang: 'id', aiTranslations: true })).toBeNull();
  });
});
