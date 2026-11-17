// Cyrillic -> Latin letters the way lyrics are written: "ты" -> "ty", "люблю" -> "lyublyu",
// Ukrainian "їжак" -> "yizhak", Serbian "љубав" -> "ljubav". One table per language; a
// language is known by letters only it writes, and a song is read by one table throughout.
import { transliterate } from 'transliteration';

type Table = Record<string, string>;

const RUSSIAN: Table = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

// Each of the others, where it differs from Russian.
const UKRAINIAN: Table = { ...RUSSIAN, г: 'h', ґ: 'g', є: 'ye', и: 'y', і: 'i', ї: 'yi' };
const BELARUSIAN: Table = { ...RUSSIAN, г: 'h', і: 'i', ў: 'u' };
/** Bulgaria's official system: ъ is a vowel ("път" -> "pat"), щ is "sht". */
const BULGARIAN: Table = { ...RUSSIAN, х: 'h', щ: 'sht', ъ: 'a', ь: 'y' };
/** Serbian and Macedonian, in the Latin alphabet they are also written in (their own letters don't overlap). */
const SOUTH_SLAVIC: Table = {
  ...RUSSIAN, ж: 'ž', х: 'h', ц: 'c', ч: 'č', ш: 'š',
  ј: 'j', љ: 'lj', њ: 'nj', џ: 'dž', ђ: 'đ', ћ: 'ć', ѓ: 'gj', ќ: 'kj', ѕ: 'dz',
};
/** Kazakh, Kyrgyz and Mongolian: the letters they add to Russian's ("Қазақстан" -> "Qazaqstan"). */
const CENTRAL_ASIAN: Table = { ...RUSSIAN, ә: 'a', ғ: 'gh', қ: 'q', ң: 'ng', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i' };

/**
 * The letters that tell a language, the first that fits a line: і is Ukrainian's unless the
 * line has a Kazakh or Belarusian letter too. Bulgarian has no letter of its own, but only it
 * writes ъ as a vowel: Russian's ъ always stands before е, ё, ю or я. (Escapes on purpose: a
 * literal in a character class was once rewritten by an editor.)
 */
const TELLS: [Table, RegExp][] = [
  [CENTRAL_ASIAN, /[\u04D9\u0493\u049B\u04A3\u04E9\u04B1\u04AF\u04BB]/i], // ә ғ қ ң ө ұ ү һ
  [BELARUSIAN, /\u045E/i], // ў
  [UKRAINIAN, /[\u0454\u0457\u0491\u0456]/i], // є ї ґ і
  [SOUTH_SLAVIC, /[\u0458\u0459\u045A\u045F\u0452\u045B\u0453\u045C\u0455]/i], // ј љ њ џ ђ ћ ѓ ќ ѕ
  [BULGARIAN, /\u044A(?![\u0435\u0451\u044E\u044F])/i], // ъ, not before е ё ю я
];

const CYRILLIC = /[\u0400-\u052F]/;

function write(line: string, table: Table): string {
  let out = '';
  for (const ch of line) {
    const lower = ch.toLowerCase();
    // A letter no table has (another language's): the generic reading, never left in Cyrillic.
    const to = table[lower] ?? (CYRILLIC.test(ch) ? transliterate(lower) : undefined);
    if (to === undefined) out += ch;
    else out += ch !== lower && to ? to[0].toUpperCase() + to.slice(1) : to;
  }
  return out;
}

/**
 * Romanizes a song's Cyrillic lines; everything else in them (Latin words, digits,
 * punctuation) stays as written. The song's language is the one most of its telling lines
 * are in, when at least a quarter of the lines tell (else Russian): a Serbian line without a
 * letter of its own is still read as Serbian. A line that tells another language (a
 * Ukrainian line in a Russian song) is read by its own.
 */
export function romanizeCyrillic(lines: string[]): string[] {
  const own = lines.map((l) => TELLS.find(([, tell]) => tell.test(l))?.[0] ?? null);
  const votes = new Map<Table, number>();
  for (const t of own) if (t) votes.set(t, (votes.get(t) ?? 0) + 1);
  const [top, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [RUSSIAN, 0];
  const song = count * 4 >= lines.length ? top : RUSSIAN;
  return lines.map((l, i) => write(l, own[i] ?? song));
}
