// Arabic-script lines (Arabic, Persian, Urdu...). Google romanizes them well, with the vowels
// the script leaves out ("ya wayli sahibi sayid"), but only when it is given the Arabic words
// alone and told their language: in a whole song of Tamil and English with Arabic phrases it
// detects another language and sends nothing, and on its own a Persian letter makes it guess
// Kurdish ("şîr al'rbyẗ"). So each line's Arabic-script pieces are asked for together, from
// one named language, and put back between the line's other words.
// When Google can't be asked, a letter-by-letter stand-in, without vowels: the script doesn't
// write them.
import { transliterate } from 'transliteration';

const ARABIC = '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
/** Arabic-script words with the spaces between them: Latin words, digits and punctuation end a piece. */
const PIECE = new RegExp(`[${ARABIC}]+(?:[\\s\\u200C\\u200D]+[${ARABIC}]+)*`, 'g');

/** Languages written in Arabic script that Google can be asked to romanize from. */
const ARABIC_SCRIPT_LANGUAGES = new Set(['ar', 'fa', 'ur', 'ps', 'ckb', 'sd', 'ug']);
/** Letters Urdu has and Arabic and Persian don't. */
const URDU = /[ٹڈڑںھہےۓ]/;
/** Letters Persian has and Arabic doesn't. */
const PERSIAN = /[پچژگ]/;
/** Letters Arabic has and Persian doesn't. */
const ARABIC_ONLY = /[ةى]/;

/**
 * Pieces as Google is asked for them from `source`: from Arabic, the Persian forms of ی and ک
 * as the Arabic ي and ك. One Persian ی in a request (شیر in an Arabic song) makes Google send
 * no romanization for any of it.
 */
export function forGoogle(pieces: string[], source: string): string[] {
  return source === 'ar' ? pieces.map((p) => p.replace(/\u06CC/g, '\u064A').replace(/\u06A9/g, '\u0643')) : pieces;
}

/** The pieces of a line in Arabic script, in order. */
export function arabicPieces(line: string): string[] {
  return line.match(PIECE) ?? [];
}

/**
 * The language to ask Google to romanize Arabic-script pieces from: the song's, when it is
 * written in Arabic script; otherwise read from the letters (Urdu, Persian), Arabic by default.
 */
export function arabicSource(language: string | null | undefined, pieces: string[]): string {
  const lang = (language ?? '').toLowerCase().split(/[-_]/)[0];
  if (lang === 'ku') return 'ckb';
  if (lang === 'pa') return 'ur'; // Punjabi in Arabic script (Shahmukhi): closest to Urdu
  if (ARABIC_SCRIPT_LANGUAGES.has(lang)) return lang;
  const text = pieces.join(' ');
  if (URDU.test(text)) return 'ur';
  if (PERSIAN.test(text) && !ARABIC_ONLY.test(text)) return 'fa';
  return 'ar';
}

/** Consonants and the letters always read one way (Arabic, then Persian and Urdu). */
const LETTER: Record<string, string> = {
  'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r',
  'ز': 'z', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'غ': 'gh', 'ف': 'f',
  'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'ء': "'", 'ؤ': "'", 'ئ': "'",
  'أ': 'a', 'إ': 'i', 'آ': 'a', 'ٱ': 'a', 'ا': 'a', 'ة': 'a', 'ى': 'a',
  'پ': 'p', 'چ': 'ch', 'ژ': 'zh', 'گ': 'g', 'ک': 'k',
  'ٹ': 't', 'ڈ': 'd', 'ڑ': 'r', 'ں': 'n', 'ہ': 'h', 'ھ': 'h', 'ۃ': 'a', 'ے': 'e', 'ۓ': 'e',
  '،': ',', '؛': ';', '؟': '?', '٪': '%',
};
/** Vowel marks, when a line has them (most lyrics don't). */
const MARK: Record<string, string> = { 'َ': 'a', 'ِ': 'i', 'ُ': 'u', 'ً': 'an', 'ٍ': 'in', 'ٌ': 'un', 'ٰ': 'a', 'ْ': '' };
const SHADDA = 'ّ';
const VOWEL_AFTER = /[اأإآىةَ-ِ]/;

/**
 * Letter by letter, for when Google can't be asked: the article as "al-", و and ي as "w" and
 * "y" where they begin a syllable and "u" and "i" where they are vowels, ع as "'" ("a" at the
 * start of a word), the vowel marks when a line has them. Unwritten short vowels stay unwritten.
 */
export function arabicLetters(text: string): string {
  const pre = text.replace(new RegExp(`(^|[^${ARABIC}])ال(?=[${ARABIC}])`, 'g'), '$1al-');
  const chars = [...pre.replace(/ـ/g, '')];
  let out = '';
  let last = ''; // the last consonant written, for a shadda
  chars.forEach((ch, i) => {
    const prev = chars[i - 1] ?? '';
    const next = chars[i + 1] ?? '';
    const atStart = !new RegExp(`[${ARABIC}]`).test(prev) || out.endsWith('al-');
    let piece: string;
    if (ch === SHADDA) piece = last;
    else if (ch in MARK) piece = MARK[ch];
    else if (/[٠-٩]/.test(ch)) piece = String(ch.charCodeAt(0) - 0x0660);
    else if (/[۰-۹]/.test(ch)) piece = String(ch.charCodeAt(0) - 0x06F0);
    else if (ch === 'و' || ch === 'ي' || ch === 'ی') {
      const glide = ch === 'و' ? 'w' : 'y';
      const vowel = ch === 'و' ? 'u' : 'i';
      // A glide before a vowel (the other of و and ي included: قيود "qyud"), or after one.
      const other = ch === 'و' ? /[يی]/ : /و/;
      piece = atStart || VOWEL_AFTER.test(next) || other.test(next) || /[aiu]$/.test(out) ? glide : vowel;
      if (next === 'ة') piece = vowel + 'y'; // ـية: "-iya"
    } else if (ch === 'ع') piece = atStart ? 'a' : "'";
    else if (ch in LETTER) piece = LETTER[ch];
    else if (new RegExp(`[${ARABIC}]`).test(ch)) piece = transliterate(ch);
    else piece = ch;
    // A long vowel after its own mark ("سَلَام"): one letter, not two.
    if ((ch === 'ا' || ch === 'ى') && out.endsWith('a')) piece = '';
    if (ch === 'ي' && piece === 'i' && out.endsWith('i')) piece = '';
    if (ch === 'و' && piece === 'u' && out.endsWith('u')) piece = '';
    if (/^[bcdfghjklmnpqrstvwxyz]+$/.test(piece)) last = piece;
    out += piece;
  });
  return out;
}

function stripMarks(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
}

/**
 * Spoken (Egyptian and Levantine) words Google reads as other, written-Arabic words, so its
 * vowels are not the ones sung: تملي "tumli" (dictate) for tamalli (always), كده "kadah",
 * ليه "lyh". Unwritten vowels can't be worked out from the letters; these few are common in
 * songs and have one reading. Arabic letters only (ي, ك): Persian and Urdu write ی and ک.
 */
const SPOKEN: Record<string, string> = {
  'تملي': 'tamalli', 'كده': 'keda', 'ليه': 'leih', 'ازاي': 'ezzay', 'إزاي': 'ezzay', 'دلوقتي': "delwa'ti",
};
const AIN = /ع/g;
const words = (s: string) => s.split(/[\s\u200C\u200D]+/).filter(Boolean);

/**
 * Google's romanization of one Arabic word, spelled as fans of the songs write it. Google
 * writes ع as "e" ("maeak", "ealaa", "eumri"), which reads as a vowel that isn't there:
 * at the start of a word it goes before a vowel ("ala", "umri"), elsewhere it is an
 * apostrophe ("ma'ak", "ba'd"). Only when the word's e's are exactly its ع's (so never a
 * Persian or Urdu e). A hamza's apostrophe at the start of a word goes ("ana", not "'ana").
 */
function fanWord(arabic: string, latin: string): string {
  const spoken = SPOKEN[arabic.replace(/[^\u0621-\u063A\u0641-\u064A]/g, '')];
  if (spoken) return latin.replace(/^(\W*)[\p{L}'’]+/u, (_, lead: string) => lead + spoken);
  let out = latin;
  const ains = arabic.match(AIN)?.length ?? 0;
  if (ains && (out.match(/e/g)?.length ?? 0) === ains) {
    out = out.replace(/(^|[^\p{L}'])e(?=[aiu])/gu, '$1').replace(/e/g, "'");
  }
  if (/^[أإآء]/.test(arabic)) out = out.replace(/^(\W*?)['’](?=[aiu])/i, '$1');
  return out;
}

/** Google's romanization of an Arabic-script piece, word by word where the words line up. */
export function fanSpelling(piece: string, latin: string): string {
  const a = words(piece);
  const l = latin.split(/(\s+)/);
  const lw = l.filter((x) => x && !/^\s+$/.test(x));
  if (a.length !== lw.length) return latin;
  let k = 0;
  return l.map((x) => (x && !/^\s+$/.test(x) ? fanWord(a[k++], x) : x)).join('');
}

/**
 * Romanizes lines with Arabic-script pieces. `ask`: Google's romanization of the pieces
 * (aligned; null for one it had nothing for), or null/throws when it couldn't be asked.
 * complete: false when Google couldn't be asked, or sent nothing for any piece (one odd word
 * can empty its whole answer): the stand-in is worth replacing later.
 */
export async function romanizeArabic(
  lines: string[],
  ask: (pieces: string[]) => Promise<(string | null)[] | null>,
): Promise<{ result: string[]; complete: boolean }> {
  const pieces = [...new Set(lines.flatMap(arabicPieces))];
  if (!pieces.length) return { result: [...lines], complete: true };
  const answer = await ask(pieces).catch(() => null);
  const romanized = new Map<string, string>();
  pieces.forEach((p, i) => {
    const r = answer?.[i]?.trim();
    romanized.set(p, r ? fanSpelling(p, stripMarks(r)) : arabicLetters(p));
  });
  const result = lines.map((l) => l.replace(PIECE, (p) => romanized.get(p) ?? arabicLetters(p)));
  return { result, complete: !!answer?.some((r) => r?.trim()) };
}
