// Chinese lines in Latin letters: Mandarin in pinyin, Cantonese in Jyutping.
//
// Mandarin: pinyin-pro reads simplified text by its word list, and reads traditional
// characters one by one, wrongly where it matters most in lyrics: 著 "zhù" for the particle
// zhe (飄著), 麼 "mó" (怎麼), 為 "wéi" (因為), 還 "huán" (還是), 嗎 "má". So a line is read as
// its simplified form, character for character (the readings line up with the original):
// a table of 1,745 traditional characters (@pinyin-pro/data, the same project's), and the
// two the table can't take because simplified Chinese writes them too: 著 is the particle 着
// except in the zhù words (著名, 顯著, 原著...), 乾 is 干 except in 乾坤 and 乾隆.
//
// Cantonese: pinyin is the wrong language for it (a user test found Eason Chan's 富士山下 in
// Mandarin readings, nothing like what he sings).
// Cantopop is mostly written in standard Chinese, so the song is told by its language when
// Spotify or the lyrics source gives one ("yue", "zh-HK"), or by the characters only
// Cantonese writes (嘅, 咗, 唔, 佢, 哋...). Its romanization is Google's Jyutping, asked for
// from Cantonese (no dictionary of our own: the one there is would add 390 KB to the
// extension); when Google can't be asked, no line rather than pinyin.
import { pinyin } from 'pinyin-pro';
import traditional from '@pinyin-pro/data/traditional';

/** Characters next to which 著 is zhù (著名, 著作, 著稱, 著述, 著者; 顯著, 土著, 名著, 原著...). */
const ZHU_AFTER = /[名作稱称述者]/;
const ZHU_BEFORE = /[顯显土名原編编論论專专巨卓昭遺遗拙]/;

/** A line in simplified characters, character for character (for reading it, not for showing it). */
export function toSimplified(line: string): string {
  const chars = [...line];
  return chars
    .map((ch, i) => {
      if (ch === '著') return ZHU_AFTER.test(chars[i + 1] ?? '') || ZHU_BEFORE.test(chars[i - 1] ?? '') ? '著' : '着';
      if (ch === '乾') return /[坤隆]/.test(chars[i + 1] ?? '') ? '乾' : '干';
      return traditional[ch] ?? ch;
    })
    .join('');
}

/** A Mandarin line in pinyin with tone marks; other words (English, numbers) as written. */
export function romanizeMandarin(line: string): string {
  return pinyin(toSimplified(line), { toneType: 'symbol', type: 'string', nonZh: 'consecutive' }).replace(/\s{2,}/g, ' ').trim();
}

/** Characters written in Cantonese and not in Mandarin (嘅 "ge3", 咗 "zo2", 唔 "m4"...). */
const CANTONESE_ONLY = /[嘅咗唔佢哋冇喺嚟啲嘢噉嗰咩乜㗎嘞囉睇搵揾畀攞冧諗]/g;
const HAN = /\p{Script=Han}/gu;

/**
 * Whether a Chinese song is sung in Cantonese: its language says so ("yue", "zh-yue", "zh-HK",
 * "zh-Hant-HK", "zh-MO"), or, when it says nothing more than Chinese, its lines use characters
 * only Cantonese writes (at least two, and one in a hundred). A language that says Mandarin
 * ("cmn", "zh-CN", "zh-TW", "zh-Hans") is taken at its word.
 */
export function isCantonese(lines: string[], language?: string | null): boolean {
  const tag = (language ?? '').toLowerCase().replace(/_/g, '-');
  if (/^(yue|zh-yue)(-|$)/.test(tag) || /^zh-(hant-)?(hk|mo)(-|$)/.test(tag)) return true;
  if (/^(cmn|zh-(cn|tw|sg|hans))(-|$)/.test(tag)) return false;
  const text = lines.join('\n');
  const marks = text.match(CANTONESE_ONLY)?.length ?? 0;
  const han = text.match(HAN)?.length ?? 0;
  return marks >= 2 && marks * 100 >= han;
}

/** Google's Jyutping with a space between syllables ("ngo5dei6" -> "ngo5 dei6"), as pinyin has. */
export function spaceJyutping(s: string): string {
  return s.replace(/([a-z]+[1-6])(?=[a-z])/gi, '$1 ').replace(/\s{2,}/g, ' ').trim();
}

export interface ChineseDeps {
  /** The song's language (Spotify's, or the lyrics source's). */
  language?: string | null;
  /** Google's romanization of lines asked for from Cantonese ("yue"); null/throws when it couldn't be asked. */
  cantonese?: (lines: string[]) => Promise<(string | null)[] | null>;
}

/**
 * A Chinese song's lines (or the Chinese runs of its lines), romanized together: Jyutping for
 * a Cantonese song, pinyin otherwise. complete: false when a Cantonese song's Jyutping couldn't
 * be had (its lines stay without one, never in pinyin, and are asked for again later).
 */
export async function romanizeChinese(lines: string[], deps: ChineseDeps): Promise<{ result: (string | null)[]; complete: boolean }> {
  if (!isCantonese(lines, deps.language)) return { result: lines.map(romanizeMandarin), complete: true };
  const answer = deps.cantonese ? await deps.cantonese(lines).catch(() => null) : null;
  const result = lines.map((_, i) => {
    const r = answer?.[i]?.trim();
    return r ? spaceJyutping(r) : null;
  });
  return { result, complete: result.some(Boolean) };
}
