// The extension's own words in the listener's language: public/_locales/<language>/messages.json
// (English, Indonesian, Spanish, Brazilian Portuguese), picked by the browser's language, English
// for any other. English is built in too: for tests, and for a word a translation lacks.
// Substitutions are written {1}, {2} in the messages (not the browsers' $1, which would need
// escaping wherever a message holds a "$").
import en from '../../public/_locales/en/messages.json';

export type MessageKey = keyof typeof en;

export function t(key: MessageKey, ...subs: string[]): string {
  let s = '';
  try {
    s = globalThis.chrome?.i18n?.getMessage(key) ?? '';
  } catch { /* no i18n here (a test): English */ }
  if (!s) s = en[key]?.message ?? key;
  return subs.reduce((out, sub, i) => out.split(`{${i + 1}}`).join(sub), s);
}

/** The language the extension's words are shown in ("en", "id", "es", "pt-BR"...). */
export function uiLanguage(): string {
  try {
    return globalThis.chrome?.i18n?.getUILanguage?.() || 'en';
  } catch {
    return 'en';
  }
}
