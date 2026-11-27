// The extension's words in every language it ships (public/_locales): the same messages, with
// the same substitutions, within the stores' limits.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from '../../src/shared/i18n';

const dir = new URL('../../public/_locales/', import.meta.url);
const read = (locale: string) => JSON.parse(readFileSync(new URL(`${locale}/messages.json`, dir), 'utf8')) as Record<string, { message: string }>;
const en = read('en');
const locales = readdirSync(dir).filter((l) => l !== 'en');
const subs = (m: string) => (m.match(/\{\d\}/g) ?? []).sort().join(',');

describe('locales', () => {
  it('ship Indonesian, Spanish and Brazilian Portuguese besides English', () => {
    expect(locales.sort()).toEqual(['es', 'id', 'pt_BR']);
  });
  for (const locale of locales) {
    it(`${locale} has every message, with the same substitutions`, () => {
      const m = read(locale);
      expect(Object.keys(m).sort()).toEqual(Object.keys(en).sort());
      for (const k of Object.keys(en)) expect(`${k}: ${subs(m[k]!.message)}`).toBe(`${k}: ${subs(en[k]!.message)}`);
    });
  }
  it('keep the name and summary within the Chrome Web Store limits, and hold no "$"', () => {
    for (const locale of ['en', ...locales]) {
      const m = read(locale);
      expect(m.extName!.message.length).toBeLessThanOrEqual(75);
      expect(m.extDescription!.message.length).toBeLessThanOrEqual(132);
      for (const [k, v] of Object.entries(m)) expect(`${k}: ${v.message.includes('$')}`).toBe(`${k}: false`);
    }
  });
  it('fall back to English, with substitutions, where the browser has no i18n', () => {
    expect(t('mainLine')).toBe('Main line');
    expect(t('alreadyIn', 'English')).toBe('Already in English: shown as it is.');
    expect(t('inLatinLetters', 'Tamil')).toBe('In English letters: the Tamil script wasn’t found.');
    expect(t('storageInfo', '2 KB', '1.2 MB')).toBe('Settings 2 KB · Cache 1.2 MB');
  });
});
