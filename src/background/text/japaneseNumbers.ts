// Numbers before a counter, read the way they are sung: 1番 "ichiban", 3日 "mikka", 1回 "ikkai".
// The dictionary leaves digits as digits ("1ban") and reads kanji numerals with the counter's
// plain sound (一回 "ichikai", 三日 "sannichi", 四年 "yonnen"). Counters change their sound
// irregularly, so the common ones are a table for 1 to 10; bigger numbers are built from it.

/** Readings for 1 to 10 (index 0 unused), in katakana. */
const COUNTERS: Record<string, string[]> = {
  人: ['', 'ヒトリ', 'フタリ', 'サンニン', 'ヨニン', 'ゴニン', 'ロクニン', 'ナナニン', 'ハチニン', 'キュウニン', 'ジュウニン'],
  日: ['', 'イチニチ', 'フツカ', 'ミッカ', 'ヨッカ', 'イツカ', 'ムイカ', 'ナノカ', 'ヨウカ', 'ココノカ', 'トオカ'],
  つ: ['', 'ヒトツ', 'フタツ', 'ミッツ', 'ヨッツ', 'イツツ', 'ムッツ', 'ナナツ', 'ヤッツ', 'ココノツ', 'トオ'],
  回: ['', 'イッカイ', 'ニカイ', 'サンカイ', 'ヨンカイ', 'ゴカイ', 'ロッカイ', 'ナナカイ', 'ハッカイ', 'キュウカイ', 'ジュッカイ'],
  番: ['', 'イチバン', 'ニバン', 'サンバン', 'ヨンバン', 'ゴバン', 'ロクバン', 'ナナバン', 'ハチバン', 'キュウバン', 'ジュウバン'],
  年: ['', 'イチネン', 'ニネン', 'サンネン', 'ヨネン', 'ゴネン', 'ロクネン', 'ナナネン', 'ハチネン', 'キュウネン', 'ジュウネン'],
  度: ['', 'イチド', 'ニド', 'サンド', 'ヨンド', 'ゴド', 'ロクド', 'ナナド', 'ハチド', 'キュウド', 'ジュウド'],
  個: ['', 'イッコ', 'ニコ', 'サンコ', 'ヨンコ', 'ゴコ', 'ロッコ', 'ナナコ', 'ハッコ', 'キュウコ', 'ジュッコ'],
  本: ['', 'イッポン', 'ニホン', 'サンボン', 'ヨンホン', 'ゴホン', 'ロッポン', 'ナナホン', 'ハッポン', 'キュウホン', 'ジュッポン'],
  分: ['', 'イップン', 'ニフン', 'サンプン', 'ヨンプン', 'ゴフン', 'ロップン', 'ナナフン', 'ハップン', 'キュウフン', 'ジュップン'],
  秒: ['', 'イチビョウ', 'ニビョウ', 'サンビョウ', 'ヨンビョウ', 'ゴビョウ', 'ロクビョウ', 'ナナビョウ', 'ハチビョウ', 'キュウビョウ', 'ジュウビョウ'],
  歳: ['', 'イッサイ', 'ニサイ', 'サンサイ', 'ヨンサイ', 'ゴサイ', 'ロクサイ', 'ナナサイ', 'ハッサイ', 'キュウサイ', 'ジュッサイ'],
  時: ['', 'イチジ', 'ニジ', 'サンジ', 'ヨジ', 'ゴジ', 'ロクジ', 'シチジ', 'ハチジ', 'クジ', 'ジュウジ'],
  時間: ['', 'イチジカン', 'ニジカン', 'サンジカン', 'ヨジカン', 'ゴジカン', 'ロクジカン', 'ナナジカン', 'ハチジカン', 'クジカン', 'ジュウジカン'],
  月: ['', 'イチガツ', 'ニガツ', 'サンガツ', 'シガツ', 'ゴガツ', 'ロクガツ', 'シチガツ', 'ハチガツ', 'クガツ', 'ジュウガツ'],
  ヶ月: ['', 'イッカゲツ', 'ニカゲツ', 'サンカゲツ', 'ヨンカゲツ', 'ゴカゲツ', 'ロッカゲツ', 'ナナカゲツ', 'ハッカゲツ', 'キュウカゲツ', 'ジュッカゲツ'],
  杯: ['', 'イッパイ', 'ニハイ', 'サンバイ', 'ヨンハイ', 'ゴハイ', 'ロッパイ', 'ナナハイ', 'ハッパイ', 'キュウハイ', 'ジュッパイ'],
  匹: ['', 'イッピキ', 'ニヒキ', 'サンビキ', 'ヨンヒキ', 'ゴヒキ', 'ロッピキ', 'ナナヒキ', 'ハッピキ', 'キュウヒキ', 'ジュッピキ'],
  枚: ['', 'イチマイ', 'ニマイ', 'サンマイ', 'ヨンマイ', 'ゴマイ', 'ロクマイ', 'ナナマイ', 'ハチマイ', 'キュウマイ', 'ジュウマイ'],
  階: ['', 'イッカイ', 'ニカイ', 'サンガイ', 'ヨンカイ', 'ゴカイ', 'ロッカイ', 'ナナカイ', 'ハッカイ', 'キュウカイ', 'ジュッカイ'],
  歩: ['', 'イッポ', 'ニホ', 'サンポ', 'ヨンホ', 'ゴホ', 'ロッポ', 'ナナホ', 'ハッポ', 'キュウホ', 'ジュッポ'],
};
for (const alias of ['か月', 'カ月', 'ヵ月', 'ケ月']) COUNTERS[alias] = COUNTERS['ヶ月']!;
COUNTERS['才'] = COUNTERS['歳']!;

const ONES = ['', 'イチ', 'ニ', 'サン', 'ヨン', 'ゴ', 'ロク', 'ナナ', 'ハチ', 'キュウ'];
const HUNDREDS: Record<number, string> = { 3: 'サンビャク', 6: 'ロッピャク', 8: 'ハッピャク' };
const THOUSANDS: Record<number, string> = { 3: 'サンゼン', 8: 'ハッセン' };

/** A number below 10,000 in katakana ("" for 0). */
function below10k(n: number): string {
  const th = Math.floor(n / 1000), h = Math.floor(n / 100) % 10, t = Math.floor(n / 10) % 10, o = n % 10;
  return (
    (th ? THOUSANDS[th] ?? (th === 1 ? 'セン' : ONES[th] + 'セン') : '') +
    (h ? HUNDREDS[h] ?? (h === 1 ? 'ヒャク' : ONES[h] + 'ヒャク') : '') +
    (t ? (t === 1 ? 'ジュウ' : ONES[t] + 'ジュウ') : '') +
    ONES[o]
  );
}

/** A whole number in katakana, up to 99,999,999. */
export function numberKana(n: number): string {
  if (n === 0) return 'ゼロ';
  const man = Math.floor(n / 10000);
  const rest = n % 10000;
  return (man ? (man === 1 ? 'イチマン' : below10k(man) + 'マン') : '') + below10k(rest);
}

const DIGIT: Record<string, number> = {
  〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};
const UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

/** The value of a number written in digits, kanji numerals or both ("1万", "二十四"); null if not a number. */
export function parseNumber(text: string): number | null {
  const s = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (!s || !/^[0-9〇零一二三四五六七八九十百千万]+$/.test(s)) return null;
  if (/^[0-9]+$/.test(s)) return Number(s);
  // Kanji digits in a row, without 十, 百, 千 or 万: 二〇二〇.
  if (/^[〇零一二三四五六七八九]{2,}$/.test(s)) return Number([...s].map((c) => DIGIT[c]).join(''));
  let total = 0, section = 0, digits: number | null = null;
  for (const m of s.matchAll(/[0-9]+|./g)) {
    const c = m[0];
    if (/^[0-9]+$/.test(c)) digits = Number(c);
    else if (c in DIGIT) digits = DIGIT[c]!;
    else if (c in UNIT) {
      section += (digits ?? 1) * UNIT[c]!;
      digits = null;
    } else if (c === '万') {
      total += (section + (digits ?? 0) || 1) * 10000;
      section = 0;
      digits = null;
    }
  }
  const n = total + section + (digits ?? 0);
  return Number.isSafeInteger(n) && n < 100_000_000 ? n : null;
}

/** Whether a counter is in the table. */
export const isCounter = (counter: string): boolean => counter in COUNTERS;

/**
 * The reading of n followed by a counter from the table, in katakana: 3 + 日 is "ミッカ",
 * 24 + 時間 "ニジュウヨジカン", 100 + 回 "ヒャッカイ". null when the pair isn't read this way.
 */
export function counterKana(n: number, counter: string): string | null {
  const table = COUNTERS[counter];
  if (!table || n < 1) return null;
  if (n <= 10) return table[n]!;
  if (counter === 'つ') return null; // つ counts to nine (and とお)
  if (counter === '日' && n === 20) return 'ハツカ';
  if ((counter === '歳' || counter === '才') && n === 20) return 'ハタチ';
  const ones = n % 10;
  if (ones) {
    // The last digit takes the counter's sound: 11回 "juuikkai", 14日 "juuyokka", 21人 "nijuuichinin".
    let last = table[ones]!;
    if (counter === '人' && ones <= 2) last = ONES[ones] + 'ニン';
    if (counter === '日' && ones !== 4) last = ONES[ones] + 'ニチ';
    return numberKana(n - ones) + last;
  }
  const whole = numberKana(n);
  const ten = counter === '日' ? 'ジュウニチ' : table[10]!; // ジュウ… or ジュッ…
  const tail = ten.slice(3);
  if (whole.endsWith('ジュウ')) return whole.slice(0, -3) + ten; // 20回 "nijukkai"
  if (whole.endsWith('ヒャク')) return ten.startsWith('ジュッ') ? whole.slice(0, -1) + 'ッ' + tail : whole + tail; // 100回 "hyakkai"
  // After セン and マン the counter sounds as after サン: 1000本 "senbon", 1000年 "sennen".
  const afterN = counter === '日' ? 'ニチ' : table[3]!.slice(2);
  return whole + afterN;
}
