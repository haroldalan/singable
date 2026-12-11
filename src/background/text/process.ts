// Romanize and/or translate a song's lines, with caching. One Google request serves both
// when the script needs Google's romanization and a translation is wanted.
import { hasEnglishVerses, sameWords } from '../../shared/lineMix';
import type { Processed } from '../../shared/types';
import { hash } from '../../shared/hash';
import { cacheGet, cacheSet, once } from '../cache';
import { RateLimited, googleLines, type GoogleResult } from './google';
import { GOOGLE_PREFERRED, romanizeLinesDetailed } from './romanize';
import { arabicSource, forGoogle } from './arabic';
import { isCantonese } from './chinese';
import { expectedScript, lineHas, songScript } from '../../shared/scripts';
import { isEnglishLine } from '../../shared/english';

const baseLang = (l?: string | null) => (l ?? '').toLowerCase().split(/[-_]/)[0];

/** Every translated line starts with a capital, as Spotify's lyrics do (Google's casing varies line to line). */
export const sentenceCase = (s: string) => s.replace(/^([\p{P}\p{Zs}]*)(\p{Ll})/u, (_, lead: string, c: string) => lead + c.toLocaleUpperCase());

export interface ProcessRequest {
  lines: string[];
  language?: string | null;
  romanize: boolean;
  translateTo: string | null;
}

/**
 * Bump when romanizer output changes, so stale cached romanizations are not reused.
 * tests/unit/romanizerVersion.test.ts fails when the output changes and this doesn't.
 * 6: each script in a line by its own engine; "chh" (not "chhh"); Gurmukhi addak doubles.
 * 8: Korean by our own engine (korean.ts): "eopseo", "piryo", "kkuminga".
 * 9: Arabic-script pieces from Google in their own language (arabic.ts), and a letter table
 *    where it can't be asked ("al-arbiya", not "laarby@").
 * 10: Japanese demonstratives in kanji the dictionary splits: 其処 "soko" (not "其 sho"), 其れ, 此れ, 此の.
 * 12: months in digits (7月 "shichigatsu", not "7 tsuki"), 降り止む "furi yamu"; Mandarin 睡不着
 *    "zháo", 看得见 "de", 舍不得 "shě"; Tamil word-final ங் "ng" (கம்மிங் "kamming").
 */
export const ROMANIZER_VERSION = 12;
const ROMANIZED_TTL = 30 * 24 * 3600_000;
const TRANSLATED_TTL = 60 * 24 * 3600_000;

/**
 * The song is already in the target language: its language (Spotify's, or the track's tag)
 * is the target and its script agrees. Chinese is left to Google: simplified and traditional
 * differ. Not when some lines are English and translations go into another language: a
 * Korean song with English verses still has lines to translate.
 */
function inLanguage(lines: string[], script: string, lang: string, target: string): boolean {
  return target !== 'zh' && lang === target &&
    (expectedScript([lang]) === script || (!expectedScript([lang]) && script === 'Latn')) &&
    (target === 'en' || !hasEnglishVerses(lines));
}

/**
 * Whether a song needs translating into `translateTo`, decided before any translation is asked
 * for (so the AI translation can be asked for alongside Google's). Language unknown: a
 * Latin-script song that reads as English needs no English translation.
 */
export function translationNeeded(lines: string[], language: string | null | undefined, translateTo: string): boolean {
  const script = songScript(lines, language);
  const lang = baseLang(language);
  const target = baseLang(translateTo);
  if (inLanguage(lines, script, lang, target)) return false;
  if (!lang && target === 'en' && script === 'Latn') {
    const worded = lines.filter((l) => /\p{L}/u.test(l));
    return worded.filter(isEnglishLine).length < worded.length * 0.6;
  }
  return true;
}

/**
 * A Mandarin song for a listener who reads Chinese (zh-CN, zh-TW): Google's translation turns
 * simplified into traditional and back, but there is nothing for the AI to translate. Asked,
 * it kept the lines as they are, as its prompt says; the server refused that answer, and the
 * second try reworded the lyrics instead and was kept (光年之外, 34 of 46 lines reworded, some
 * in meaning, 2026-12-11). A Cantonese song, or one with English verses, still has lines to
 * translate.
 */
export function chineseIntoChinese(lines: string[], language: string | null | undefined, translateTo: string): boolean {
  return baseLang(translateTo) === 'zh' && songScript(lines, language) === 'Hani' && !isCantonese(lines, language) && !hasEnglishVerses(lines);
}

export async function processLines(req: ProcessRequest): Promise<Processed> {
  const lines = req.lines;
  const script = songScript(lines, req.language);
  const key = hash(lines.join('\n'));
  // The script (decided with the language: kanji-only lines are Japanese in a Japanese song)
  // is part of the key, so a song first seen without its language can't keep the wrong reading.
  // A Cantonese song is told apart from a Mandarin one by its language as well as its lines.
  const reading = script === 'Hani' && isCantonese(lines, req.language) ? 'Hani-yue' : script;
  const rmKey = `rm${ROMANIZER_VERSION}:${reading}:${key}`;
  const trKey = req.translateTo ? `tr:${req.translateTo}:${key}` : null;

  // Already in the target language (Spotify's or the track's tag agrees with the script):
  // nothing to translate. Chinese is left to Google: simplified and traditional differ.
  const target = baseLang(req.translateTo);
  const lang = baseLang(req.language);
  // Not when some lines are English and translations go into another language: a Korean song
  // with English verses still has lines to translate (decided by the lines, not the song).
  const sameLanguage = !!req.translateTo && inLanguage(lines, script, lang, target);

  // Shared Google call: translation (+ romanization when Google is the romanizer).
  let googleCall: Promise<GoogleResult> | null = null;
  let googleCallHasRm = false;
  let rmCall: Promise<GoogleResult> | null = null;
  const google = (wantRm: boolean) => {
    if (!googleCall) {
      googleCallHasRm = wantRm;
      googleCall = googleLines(lines, req.translateTo ?? 'en', wantRm, fetch, { translation: !!trKey && !sameLanguage });
      return googleCall;
    }
    // The shared call was made without romanization (the translation got there first, and
    // the script has a local romanizer): a caller that now needs Google's gets its own call,
    // never the shared one, which would answer with nothing.
    if (wantRm && !googleCallHasRm) return (rmCall ??= googleLines(lines, req.translateTo ?? 'en', true, fetch, { translation: false }));
    return googleCall;
  };
  const googleRomanizes = GOOGLE_PREFERRED.has(script);

  const romanized = req.romanize
    ? once(rmKey, async (): Promise<{ out: (string | null)[]; incomplete: boolean }> => {
        const cached = await cacheGet<(string | null)[]>(rmKey);
        if (cached) return { out: cached, incomplete: false };
        const { lines: out, complete } = await romanizeLinesDetailed(lines, script, {
          google: async (subset) => {
            // Google romanizes the whole song in the same request as the translation.
            const all = await google(true);
            // The backup has no romanization: Google is unreachable for that, so nothing
            // second-best is cached.
            if (all.backup) throw new RateLimited('Google Translate is rate-limiting this network');
            // Its romanization lost the line breaks: a stopgap now (not cached), Google next time.
            if (all.romanizationLost) throw new Error("Google's romanization couldn't be put back line by line");
            // A run that is a whole line: from that answer. Runs that are part of a line (an
            // Arabic phrase in a French line): one more request for all of them, never one each.
            const trimmed = lines.map((l) => l.trim());
            const out = subset.map((l) => { const i = trimmed.indexOf(l.trim()); return i >= 0 ? all.romanized[i] ?? null : undefined; });
            const parts = subset.filter((_, k) => out[k] === undefined);
            if (parts.length) {
              const more = await googleLines(parts, req.translateTo ?? 'en', true, fetch, { translation: false });
              if (more.romanizationLost) throw new Error("Google's romanization couldn't be put back line by line");
              let q = 0;
              out.forEach((v, k) => { if (v === undefined) out[k] = more.romanized[q++] ?? null; });
            }
            return out as (string | null)[];
          },
          language: req.language,
          // Cantonese: Google's Jyutping, asked for from Cantonese (chinese.ts).
          cantonese: async (subset) => {
            const res = await googleLines(subset, req.translateTo ?? 'en', true, fetch, { translation: false, source: 'yue' });
            if (res.romanizationLost) throw new Error("Google's romanization couldn't be put back line by line");
            return res.romanized;
          },
          arabic: async (pieces) => {
            const source = arabicSource(req.language, pieces);
            const res = await googleLines(forGoogle(pieces, source), req.translateTo ?? 'en', true, fetch, { translation: false, source });
            if (res.romanizationLost) throw new Error("Google's romanization couldn't be put back line by line");
            return res.romanized;
          },
        });
        // Stopgaps (transliteration, unread kanji, Google unreachable) are retried next time,
        // and so is an answer with nothing in it for a song that has words to romanize.
        const empty = script !== 'Latn' && lines.some((l) => /\p{L}/u.test(l)) && !out.some(Boolean);
        if (complete && !empty) await cacheSet(rmKey, out, ROMANIZED_TTL);
        return { out, incomplete: !complete || empty };
      })
    : Promise.resolve(null);

  // Google detects one language for the whole request: a song sung mostly in English comes
  // back with its Korean words left as they were ("Don't want no riddle, 말해줘"). Lines in the
  // song's own script that came back unchanged are asked once more, from the song's language.
  // Only that script's lines: a Hindi line in a Tamil song isn't Tamil.
  const own = expectedScript([lang]);
  const unchangedIn = (tr: string[]) =>
    own ? lines.map((_, i) => i).filter((i) => lineHas(lines[i], own) && (!tr[i] || tr[i].trim().toLowerCase() === lines[i].trim().toLowerCase())) : [];
  /** 'done': asked (whether or not anything changed); 'failed': not asked, worth another try. */
  const repair = async (tr: string[]): Promise<'none' | 'done' | 'failed'> => {
    const unchanged = unchangedIn(tr);
    // Lines already in the language translations go into came back as they are: nothing to ask.
    if (!unchanged.length || !lang || lang === target) return 'none';
    try {
      const more = await googleLines(unchanged.map((i) => lines[i]), req.translateTo ?? 'en', false, fetch, { source: lang });
      if (more.incomplete) return 'failed';
      unchanged.forEach((i, k) => { if (more.translated[k]) tr[i] = sentenceCase(more.translated[k]); });
      return 'done';
    } catch {
      return 'failed'; // the first answer stands, and the repair is tried again next play
    }
  };
  const fixKey = trKey ? `fix:${trKey}` : null;

  const translated = trKey && !sameLanguage
    ? once(trKey, async () => {
        const cached = await cacheGet<string[]>(trKey);
        if (cached) {
          // Kept from before this repair existed: repaired once (marked, so not on every play).
          if (fixKey && unchangedIn(cached).length && !(await cacheGet<boolean>(fixKey))) {
            const out = [...cached];
            if ((await repair(out)) === 'done') {
              await cacheSet(trKey, out, TRANSLATED_TTL);
              await cacheSet(fixKey, true, TRANSLATED_TTL);
            }
            return out;
          }
          return cached;
        }
        const res = await google(req.romanize && googleRomanizes);
        const out = res.translated.map(sentenceCase);
        const fixed = await repair(out);
        // Lines left without a translation: shown as they are, and asked again another time.
        // A repair that couldn't be asked is tried again on the next play (no marker).
        if (!res.incomplete) {
          await cacheSet(trKey, out, TRANSLATED_TTL);
          if (fixKey && fixed !== 'failed') await cacheSet(fixKey, true, TRANSLATED_TTL);
        }
        return out;
      })
    : Promise.resolve(null);

  const [r, t] = await Promise.allSettled([romanized, translated]);
  if (r.status === 'rejected' && t.status === 'rejected') throw r.reason;
  return {
    script,
    romanized: r.status === 'fulfilled' ? r.value?.out ?? null : null,
    // A stopgap romanization (Google unreachable, an unread kanji): the page asks again later.
    ...(r.status === 'fulfilled' && r.value?.incomplete ? { incomplete: true } : {}),
    // A line Google sent back unchanged (bar its case or punctuation) has no translation.
    translated: t.status === 'fulfilled' ? t.value?.map((x, i) => (x && !sameWords(x, lines[i]) ? x : null)) ?? null : null,
    ...(t.status === 'rejected' ? { translateError: String((t.reason as Error)?.message || t.reason) } : {}),
  };
}
