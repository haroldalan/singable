// The languages a song can be translated into: the extension's own list (its language picker),
// so the two never differ. A language's English name is what the AI is asked to write in.
import { LANGUAGES } from '../../src/shared/languages';
import { expectedScript, otherScripts, scriptCounts } from '../../src/shared/scripts';

const NAMES = new Map(LANGUAGES);

/**
 * How the AI is told a language where the picker's label isn't how a person would say it:
 * Google's "pt" is Brazilian Portuguese, and the AI's translations match it (European forms
 * such as "Deixe-me" came through before, 2026-11-27).
 */
const SAY_AS: Record<string, string> = { pt: 'Brazilian Portuguese' };

/** The English name of a target language code ("ta" -> "Tamil"); undefined for one the extension doesn't offer. */
export const languageName = (code: string): string | undefined => (NAMES.has(code) ? SAY_AS[code] ?? NAMES.get(code) : undefined);

/**
 * Whether translations into this language are served: TARGETS names it, or is "*" (every
 * language the extension offers). Changing TARGETS is all it takes: the extension keeps no
 * list of its own, it asks and is told.
 */
export const serves = (targets: string[], target: string): boolean =>
  NAMES.has(target) && (targets.includes('*') || targets.includes(target));

/**
 * Languages the script table gives one script that are written in Latin letters as well: the
 * AI writes Serbian either way, and both are Serbian.
 */
const ALSO_LATIN = new Set(['sr']);

/**
 * Whether an answer is a translation into the target language, as far as its letters show.
 * Measured on made-up lines, 2026-11-23, before the prompt said which script to write in: the
 * AI answered Korean lines in Chinese for Japanese, gave Chinese lines back unchanged for
 * Korean, and wrote Urdu in Latin letters. Such an answer is asked for again, and never kept.
 *
 * - An answer that changes no line translates nothing (a song is only asked about when it
 *   isn't in the target language already).
 * - Where the target language has a script of its own (kana for Japanese, Tamil letters,
 *   Cyrillic ...), at least half the letters must be in it. A line kept as it is in Latin
 *   letters (a name, an English hook) says nothing; one kept in another script counts.
 *   A language written in Latin letters, or whose script isn't known here, isn't judged.
 */
export function inTargetLanguage(translations: string[], lines: string[], target: string): boolean {
  const kept = (i: number) => translations[i]!.trim() === lines[i];
  if (translations.every((_, i) => kept(i))) return false;
  const want = expectedScript([target]);
  if (!want) return true;
  const own = new Set([want, ...otherScripts([target]), ...(want === 'Jpan' ? ['Hani' as const] : []), ...(ALSO_LATIN.has(target) ? ['Latn' as const] : [])]);
  let all = 0;
  let inOwn = 0;
  let kana = 0;
  translations.forEach((t, i) => {
    for (const [script, n] of scriptCounts(t)) {
      if (script === 'Latn' && kept(i)) continue;
      all += n;
      if (own.has(script)) inOwn += n;
      if (script === 'Jpan') kana += n;
    }
  });
  // Japanese is kana and kanji together; kanji with no kana anywhere is Chinese.
  if (want === 'Jpan' && all && !kana) return false;
  return inOwn * 2 >= all;
}
