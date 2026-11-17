// Cyrillic -> Latin letters the way lyrics are written, without diacritics: "ты" -> "ty",
// "люблю" -> "lyublyu", Ukrainian "їжак" -> "yizhak". One table per language: a letter read
// wrongly is a change to its table, and another language is another table.

type Table = Record<string, string>;

const RUSSIAN: Table = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/** Ukrainian, where it differs from Russian. */
const UKRAINIAN: Table = { ...RUSSIAN, г: 'h', ґ: 'g', є: 'ye', и: 'y', і: 'i', ї: 'yi' };

/** Letters only Ukrainian uses: a line with one is read as Ukrainian. */
const UKRAINIAN_LETTERS = /[єїґі]/i;

/** Romanizes the Cyrillic letters of a line; everything else (Latin words, digits, punctuation) stays as written. */
export function romanizeCyrillic(line: string): string {
  const table = UKRAINIAN_LETTERS.test(line) ? UKRAINIAN : RUSSIAN;
  let out = '';
  for (const ch of line) {
    const lower = ch.toLowerCase();
    const to = table[lower];
    if (to === undefined) out += ch;
    else out += ch !== lower && to ? to[0].toUpperCase() + to.slice(1) : to;
  }
  return out;
}
