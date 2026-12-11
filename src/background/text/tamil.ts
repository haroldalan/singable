// Tamil -> Latin letters as Tamil fans write lyrics ("Tanglish"), by tamil-romanizer's
// practical scheme with two changes:
// - The long ே and ோ are "e" and "o", not "ae" and "oa": "engeyo", "thedi", "ayyo",
//   "rangoli", "pogum", as lyric posts, titles and fans write them. Tamil readers know the
//   length; "ae" reads as another vowel to everyone else, and "oa" as two.
// - த between vowels is "dh", as it is after a nasal ("indha") and as fans write it
//   ("kaadhal", "adhu", "podhum"); the library's "d" reads as ட.
// Words in the library's list of names and loanwords ("hero", "phone", "Chennai") stay as listed.
import { romanize } from 'tamil-romanizer';

type Consonant = Partial<Record<'DEFAULT' | 'WORD_INITIAL' | 'INTERVOCALIC' | 'POST_NASAL' | 'GEMINATE', string>>;
const romanizeWith = romanize as unknown as (text: string, options?: { exceptions?: boolean; table?: Record<string, Consonant> }) => string;

const TABLE: Record<string, Consonant> = {
  'த': { DEFAULT: 'th', INTERVOCALIC: 'dh', POST_NASAL: 'dh', GEMINATE: 'tth' },
};

/** ே ோ ஏ ஓ -> ெ ொ எ ஒ: the short letters, which the scheme writes "e" and "o". */
const SHORT: Record<string, string> = { 'ே': 'ெ', 'ோ': 'ொ', 'ஏ': 'எ', 'ஓ': 'ஒ' };
const LONG_E_O = /[ேோஏஓ]/g;
const TAMIL = /[஀-௿]/;
/** ங் ending a word (only punctuation after it). */
const FINAL_NGA = /\u0B99\u0BCD[^\u0B80-\u0BFF]*$/;

/** One Tamil line in Latin letters; other words (English, numbers) as written. */
export function romanizeTamil(line: string): string {
  return line
    .split(/(\s+)/)
    .map((word) => {
      if (!TAMIL.test(word)) return word;
      // A word the library lists (a place, a loanword): its listed spelling.
      const listed = romanizeWith(word);
      if (listed !== romanizeWith(word, { exceptions: false })) return listed;
      const out = romanizeWith(word.replace(LONG_E_O, (c) => SHORT[c]), { exceptions: false, table: TABLE });
      // The scheme writes ங் "n", right before க (எங்க "enga"), where the g is heard in the next
      // letter; at a word's end nothing carries it, so loanwords lost it: கம்மிங் "kammin",
      // டார்லிங் "taarlin" (2026-12-11). There it is "ng".
      return FINAL_NGA.test(word) ? out.replace(/n(?=[^a-z]*$)/i, 'ng') : out;
    })
    .join('');
}
