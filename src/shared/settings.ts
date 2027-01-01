import { DEFAULT_SETTINGS, EXTRA_LANGS_MAX, type Settings } from './types';
import { LANGUAGES } from './languages';
import { uiLanguage } from './i18n';

const KEY = 'settings';

/**
 * A language tag ("pt-BR", "zh-Hant-HK", "he") as a Google Translate target ("pt", "zh-TW",
 * "iw"), or null when Google Translate doesn't translate into it.
 */
export function targetLanguageOf(lang: string | null | undefined): string | null {
  if (!lang) return null;
  const codes = new Set(LANGUAGES.map(([c]) => c));
  const tag = lang.replace('_', '-');
  const base = tag.split('-')[0].toLowerCase();
  if (base === 'zh') return /TW|HK|MO|Hant/i.test(tag) ? 'zh-TW' : 'zh-CN';
  const alias: Record<string, string> = { he: 'iw', jv: 'jw', nb: 'no', nn: 'no', fil: 'fil', mni: 'mni-Mtei' };
  const code = alias[base] ?? base;
  return codes.has(code) ? code : null;
}

/** The browser's language as a Google Translate target (zh-TW stays zh-TW, he is iw), or English. */
export function browserTargetLanguage(lang = typeof navigator !== 'undefined' ? navigator.language : 'en'): string {
  return targetLanguageOf(lang) ?? 'en';
}

/**
 * The language translations go into for someone who hasn't chosen one: the browser's web
 * content language (navigator.language), unless that is English and the browser itself, and
 * so the extension's own words, are in another language Google Translate serves. A Chrome in
 * Indonesian whose content language was left at English then translates into Indonesian, the
 * language the popup speaks to them.
 */
export function defaultTargetLanguage(
  content = typeof navigator !== 'undefined' ? navigator.language : 'en',
  ui = uiLanguage(),
): string {
  const fromContent = browserTargetLanguage(content);
  return fromContent === 'en' ? targetLanguageOf(ui) ?? fromContent : fromContent;
}

/** Settings for someone who hasn't changed any: the target language follows the browser. */
export function defaults(): Settings {
  return { ...DEFAULT_SETTINGS, targetLang: defaultTargetLanguage() };
}

/**
 * Stored settings over the defaults. Keys older builds stored are dropped (fillMissing,
 * restoreNative) or folded in: original, romanization and translation all switched on
 * beneath the main line becomes "all three lines".
 */
export function settingsFrom(stored: unknown): Settings {
  const d = defaults();
  const s = (stored ?? {}) as Record<string, unknown>;
  const mode = s.mode === 'original' || s.mode === 'romanized' || s.mode === 'translated' ? s.mode : d.mode;
  let allLines = typeof s.allLines === 'boolean' ? s.allLines : d.allLines;
  if (typeof s.allLines !== 'boolean' && ['showOriginal', 'showRomanized', 'showTranslation'].some((k) => k in s)) {
    const on = { original: s.showOriginal === true, romanized: s.showRomanized === true, translated: s.showTranslation === true };
    on[mode] = true;
    allLines = on.original && on.romanized && on.translated;
  }
  const targetLang = typeof s.targetLang === 'string' && s.targetLang ? s.targetLang : d.targetLang;
  const codes = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => LANGUAGES.some(([c]) => c === x)))] : []);
  const extraLangs = codes(s.extraLangs).filter((c) => c !== targetLang).slice(0, EXTRA_LANGS_MAX);
  return {
    mode,
    targetLang,
    extraLangs,
    translitLangs: codes(s.translitLangs).filter((c) => c === targetLang || extraLangs.includes(c)),
    twoLines: typeof s.twoLines === 'boolean' ? s.twoLines : d.twoLines,
    allLines,
    showPill: typeof s.showPill === 'boolean' ? s.showPill : d.showPill,
    aiTranslations: typeof s.aiTranslations === 'boolean' ? s.aiTranslations : d.aiTranslations,
    wordSweep: typeof s.wordSweep === 'boolean' ? s.wordSweep : d.wordSweep,
  };
}

/** The top-level keys 3.1.6 kept its preferences under. */
const LEGACY = ['targetLang', 'preferredMode', 'showPill', 'dualLyrics'] as const;

/**
 * Settings 3.1.6 saved, as 4.x settings: the language, the mode, the switcher and "dual
 * lyrics" (the original beneath the main line: two lines) carry over. The three-line view is
 * new and starts off. null: no 3.1.6 settings were saved.
 */
export function settingsFromLegacy(got: Record<string, unknown>): Settings | null {
  if (!LEGACY.some((k) => got[k] !== undefined)) return null;
  // 3.1.6 wrote Javanese as 'jv'; Google Translate says 'jw'.
  const lang = got.targetLang === 'jv' ? 'jw' : got.targetLang;
  return settingsFrom({ mode: got.preferredMode, targetLang: lang, showPill: got.showPill, twoLines: got.dualLyrics });
}

export async function loadSettings(): Promise<Settings> {
  try {
    const got = await chrome.storage.sync.get([KEY, ...LEGACY]);
    if (got[KEY] === undefined) {
      // First run after an update from 3.1.6: its choices, written once as ours.
      const migrated = settingsFromLegacy(got);
      if (migrated) {
        await chrome.storage.sync.set({ [KEY]: migrated }).catch(() => {});
        return migrated;
      }
    }
    return settingsFrom(got[KEY]);
  } catch {
    return defaults();
  }
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = settingsFrom({ ...(await loadSettings()), ...patch });
  await chrome.storage.sync.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(fn: (s: Settings) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[KEY]) fn(settingsFrom(changes[KEY].newValue));
  });
}

// Songs whose lyrics the listener sent back to Spotify ("Not this song"): a per-song choice
// kept with the settings (Clear cache doesn't touch it), following the listener's devices.
const SPOTIFY_ONLY = 'spotifyOnly';
const SPOTIFY_ONLY_MAX = 250;

export async function loadSpotifyOnly(): Promise<string[]> {
  try {
    const got = await chrome.storage.sync.get(SPOTIFY_ONLY);
    const v = got[SPOTIFY_ONLY];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Sends a song's lyrics back to Spotify (on), or lets the extension help with it again (off). */
export async function setSpotifyOnly(id: string, on: boolean): Promise<string[]> {
  const ids = (await loadSpotifyOnly()).filter((x) => x !== id);
  if (on) ids.push(id);
  const next = ids.slice(-SPOTIFY_ONLY_MAX);
  await chrome.storage.sync.set({ [SPOTIFY_ONLY]: next });
  return next;
}

export function onSpotifyOnlyChanged(fn: (ids: string[]) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[SPOTIFY_ONLY]) fn((changes[SPOTIFY_ONLY].newValue as string[] | undefined) ?? []);
  });
}

// The languages the listener chose in the popup, most recent first: shown at the top of its list.
const RECENT_LANGS = 'recentLangs';
const RECENT_LANGS_MAX = 4;

export async function loadRecentLanguages(): Promise<string[]> {
  try {
    const v = (await chrome.storage.sync.get(RECENT_LANGS))[RECENT_LANGS];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_LANGS_MAX) : [];
  } catch {
    return [];
  }
}

/**
 * Puts a language chosen just now first among the recent ones, and the one it replaces right
 * after it: a language set before recent ones were kept (or never chosen from this list) stays
 * near the top once it is left, rather than dropping back into the long list.
 */
export async function rememberLanguage(code: string, left?: string | null): Promise<string[]> {
  const first = left && left !== code ? [code, left] : [code];
  const next = [...first, ...(await loadRecentLanguages()).filter((c) => !first.includes(c))].slice(0, RECENT_LANGS_MAX);
  await chrome.storage.sync.set({ [RECENT_LANGS]: next });
  return next;
}

/** "Reset data": settings, per-song choices and recent languages back to their defaults (the caller clears the cache). */
export async function resetSettings(): Promise<void> {
  await chrome.storage.sync.remove([KEY, SPOTIFY_ONLY, RECENT_LANGS]);
}
