// The popup's small decisions, kept apart from its page so tests can reach them.
import { targetLanguageOf } from '../../src/shared/settings';

/** How many languages "Your languages" shows at most. */
export const YOURS_MAX = 5;

/**
 * The languages at the top of the list: the ones chosen lately (most recent first), then the
 * browser's own (the language the extension speaks, then the web content languages), as
 * Google Translate codes, each once.
 */
export function yourLanguages(recent: string[], browserTags: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const code of [...recent, ...browserTags.map(targetLanguageOf)]) {
    if (code && !out.includes(code)) out.push(code);
  }
  return out.slice(0, YOURS_MAX);
}

/** The three modes' browser commands, in the popup's order (wxt.config.ts names them). */
export const MODE_COMMANDS = ['mode-original', 'mode-romanized', 'mode-translated'] as const;

/**
 * The shortcuts assigned to the three modes, in brief: "Alt+Shift+O/R/T" when they share their
 * modifiers ("⌥⇧O/R/T" as a Mac writes them), else each in full ("Alt+Shift+O, Ctrl+Y").
 * '' when none is assigned.
 */
export function shortcutsInBrief(shortcuts: (string | null | undefined)[]): string {
  const set = shortcuts.filter((s): s is string => !!s && !!s.trim()).map((s) => s.trim());
  if (!set.length) return '';
  const split = (s: string) => {
    const plus = s.lastIndexOf('+');
    // "Alt+Shift+O": the modifiers end at the last "+"; "⌥⇧O": every character but the key is one.
    return plus > 0 ? [s.slice(0, plus + 1), s.slice(plus + 1)] : [s.slice(0, -1), s.slice(-1)];
  };
  const parts = set.map(split);
  const prefix = parts[0]![0];
  if (set.length > 1 && prefix && parts.every(([p]) => p === prefix)) return prefix + parts.map(([, k]) => k).join('/');
  return set.join(', ');
}

/** Text with letters in a script other than Latin (Hangul, kana, Devanagari...): worth romanizing. */
export function needsRomanizing(text: string): boolean {
  return /(?!\p{Script=Latin})\p{L}/u.test(text);
}
