// Japanese read as it's sung, with one spacing everywhere (Sam's user test, 2026-11-27).
// Common single words and invented phrases only (not lyrics of any song). Token rows are
// kuromoji's own output for them.
import { describe, expect, it } from 'vitest';
import {
  parseJapaneseLine, prepareJapaneseLine, repairSmallKana, romanizeJapaneseTokens, type JapaneseToken,
} from '../../src/background/text/japanese';
import { counterKana, numberKana, parseNumber } from '../../src/background/text/japaneseNumbers';

/** Tokens as kuromoji gives them: [surface, pos, pos_detail_1, basic_form, reading]. */
const tok = (rows: [string, string, string, string, string?][]): JapaneseToken[] =>
  rows.map(([surface_form, pos, pos_detail_1, basic_form, reading]) => ({ surface_form, pos, pos_detail_1, basic_form, reading }));
const rom = (rows: [string, string, string, string, string?][]) => romanizeJapaneseTokens(tok(rows));

describe('Japanese: a small kana never starts a word', () => {
  it('joins a small kana or a long-vowel bar to the sound before it', () => {
    // The dictionary splits slang at the small kana and leaves the rest unread.
    expect(rom([['すげ', '動詞', '自立', 'すげる', 'スゲ'], ['ぇな', '名詞', '一般', '*']])).toBe('sugeena');
    expect(rom([['すげ', '動詞', '自立', 'すげる', 'スゲ'], ['ー', '名詞', '一般', '*']])).toBe('sugee');
    // A vowel drawn out at full size is the same sound.
    expect(rom([['すげ', '動詞', '自立', 'すげる', 'スゲ'], ['え', 'フィラー', '*', 'え', 'エ']])).toBe('sugee');
    expect(rom([['うる', '動詞', '自立', 'うる', 'ウル'], ['せ', '動詞', '接尾', 'せる', 'セ'], ['え', 'フィラー', '*', 'え', 'エ']])).toBe('urusee');
    // A lone え after a pause is still a word.
    expect(rom([['あ', '感動詞', '*', 'あ', 'ア'], ['、', '記号', '読点', '、'], ['え', 'フィラー', '*', 'え', 'エ']])).toBe('a, e');
  });

  it('parses the rest of a token again once its small kana has moved back', async () => {
    const parses: Record<string, JapaneseToken[]> = {
      すげぇすげぇな: tok([['すげ', '動詞', '自立', 'すげる', 'スゲ'], ['ぇすげぇな', '名詞', '一般', '*']]),
      すげぇな: tok([['すげ', '動詞', '自立', 'すげる', 'スゲ'], ['ぇな', '名詞', '一般', '*']]),
      な: tok([['な', '助詞', '終助詞', 'な', 'ナ']]),
    };
    const parse = async (text: string) => parses[text] ?? tok([[text, '名詞', '一般', '*']]);
    const tokens = await repairSmallKana(await parse('すげぇすげぇな'), parse);
    expect(tokens.map((t) => t.surface_form)).toEqual(['すげぇ', 'すげぇ', 'な']);
    expect(romanizeJapaneseTokens(tokens)).toBe('sugee sugee na');
    // At the start of a line there is nothing to join it to.
    expect((await repairSmallKana(tok([['ぁ', '名詞', '一般', '*']]), parse)).map((t) => t.surface_form)).toEqual(['ぁ']);
  });
});

describe('Japanese: readings as sung', () => {
  it('reads 良い on its own as "ii", its other forms and set phrases with "yo"', () => {
    expect(rom([['良い', '形容詞', '自立', '良い', 'ヨイ'], ['ね', '助詞', '終助詞', 'ね', 'ネ']])).toBe('ii ne');
    expect(rom([['良かっ', '形容詞', '自立', '良い', 'ヨカッ'], ['た', '助動詞', '*', 'た', 'タ']])).toBe('yokatta');
    expect(rom([['心地', '名詞', '一般', '心地', 'ココチ'], ['良い', '形容詞', '自立', '良い', 'ヨイ']])).toBe('kokochi yoi');
    expect(rom([['よい', '形容詞', '自立', 'よい', 'ヨイ']])).toBe('yoi');
    expect(rom([['気持ち良い', '形容詞', '自立', '気持ち良い', 'キモチヨイ']])).toBe('kimochi ii');
    expect(rom([['仲良い', '形容詞', '自立', '仲良い', 'ナカヨイ']])).toBe('nakayoi');
  });

  it('reads 人 after の as "hito", a word of its own', () => {
    // The dictionary misreads kana before it as a name ending in の and makes 人 the suffix "jin".
    expect(rom([['ぼっ', '動詞', '自立', 'ぼる', 'ボッ'], ['ちの', '名詞', '固有名詞', 'ちの', 'チノ'], ['人', '名詞', '接尾', '人', 'ジン']])).toBe('botchino hito');
    expect(rom([['日本', '名詞', '固有名詞', '日本', 'ニッポン'], ['人', '名詞', '接尾', '人', 'ジン']])).toBe('nipponjin');
  });

  it('spells ひとりぼっち like 一人ぼっち, which the dictionary knows', () => {
    expect(prepareJapaneseLine('ひとりぼっちの猫')).toBe('一人ぼっちの猫');
    expect(rom([['一人ぼっち', '名詞', '一般', '一人ぼっち', 'ヒトリボッチ'], ['の', '助詞', '連体化', 'の', 'ノ'], ['人', '名詞', '一般', '人', 'ヒト']])).toBe('hitoribotchi no hito');
  });

  it('reads digits and kanji numerals before a counter in Japanese', () => {
    expect(rom([['1', '名詞', '数', '*'], ['番', '名詞', '接尾', '番', 'バン']])).toBe('ichiban');
    expect(rom([['1', '名詞', '数', '*'], ['番', '名詞', '接尾', '番', 'バン'], ['星', '名詞', '接尾', '星', 'ボシ']])).toBe('ichibanboshi');
    expect(rom([['3', '名詞', '数', '*'], ['日', '名詞', '接尾', '日', 'ニチ']])).toBe('mikka');
    expect(rom([['1', '名詞', '数', '*'], ['つ', '助動詞', '*', 'つ', 'ツ']])).toBe('hitotsu');
    expect(rom([['2', '名詞', '数', '*'], ['人', '名詞', '接尾', '人', 'ニン'], ['で', '助詞', '格助詞', 'で', 'デ']])).toBe('futari de');
    expect(rom([['24', '名詞', '数', '*'], ['時間', '名詞', '接尾', '時間', 'ジカン']])).toBe('nijuuyojikan');
    expect(rom([['5', '名詞', '数', '*'], ['秒', '名詞', '接尾', '秒', 'ビョウ']])).toBe('gobyou');
    // Kanji numerals the dictionary reads with the counter's plain sound.
    expect(rom([['一', '名詞', '数', '一', 'イチ'], ['回', '名詞', '接尾', '回', 'カイ']])).toBe('ikkai');
    expect(rom([['四', '名詞', '数', '四', 'ヨン'], ['年', '名詞', '接尾', '年', 'ネン']])).toBe('yonen');
    expect(rom([['二', '名詞', '数', '二', 'ニ'], ['十', '名詞', '数', '十', 'ジュウ'], ['日', '名詞', '接尾', '日', 'ニチ']])).toBe('hatsuka');
    expect(rom([['十', '名詞', '数', '十', 'ジュウ'], ['分', '名詞', '接尾', '分', 'フン']])).toBe('juubun');
    expect(rom([['三', '名詞', '数', '三', 'サン'], ['人', '名詞', '接尾', '人', 'ニン']])).toBe('sannin');
    // A number with no counter stays as written.
    expect(rom([['3', '名詞', '数', '*'], ['、', '記号', '読点', '、'], ['2', '名詞', '数', '*']])).toBe('3, 2');
  });

  it('reads a month written in digits as the month, not the moon', () => {
    // As the dictionary gives them: after digits, 月 is the noun "tsuki" (2026-12-11: "7 tsuki no sora").
    const month = (n: string, reading = 'ツキ'): [string, string, string, string, string?][] => [[n, '名詞', '数', '*'], ['月', '名詞', '一般', '月', reading]];
    expect(rom([...month('7'), ['の', '助詞', '連体化', 'の', 'ノ'], ['空', '名詞', '一般', '空', 'ソラ']])).toBe('shichigatsu no sora');
    expect(rom([...month('4'), ['は', '助詞', '係助詞', 'は', 'ハ']])).toBe('shigatsu wa');
    expect(rom(month('12'))).toBe('juunigatsu');
    expect(rom([...month('3'), ['9', '名詞', '数', '*'], ['日', '名詞', '接尾', '日', 'ニチ']])).toBe('sangatsu kokonoka');
    expect(rom([...month('8'), ['32', '名詞', '数', '*'], ['日', '名詞', '接尾', '日', 'ニチ']])).toBe('hachigatsu sanjuuninichi');
    // The moon is still the moon.
    expect(rom([['月', '名詞', '一般', '月', 'ツキ'], ['が', '助詞', '格助詞', 'が', 'ガ'], ['綺麗', '名詞', '形容動詞語幹', '綺麗', 'キレイ']])).toBe('tsuki ga kirei');
  });

  it('reads 降り止む (the rain stops) as furu, not oriru', () => {
    // Lemon (Kenshi Yonezu): the dictionary splits it and reads 降り as 降りる.
    const rain = (rest: [string, string, string, string, string?][]) => rom([['雨', '名詞', '一般', '雨', 'アメ'], ['が', '助詞', '格助詞', 'が', 'ガ'], ['降り', '動詞', '自立', '降りる', 'オリ'], ...rest]);
    expect(rain([['止む', '動詞', '自立', '止む', 'ヤム'], ['まで', '助詞', '副助詞', 'まで', 'マデ']])).toBe('ame ga furi yamu made');
    expect(rain([['止ま', '動詞', '自立', '止む', 'ヤマ'], ['ない', '助動詞', '*', 'ない', 'ナイ']])).toBe('ame ga furi yamanai');
    // Getting off is still oriru.
    expect(rom([['電車', '名詞', '一般', '電車', 'デンシャ'], ['を', '助詞', '格助詞', 'を', 'ヲ'], ['降り', '動詞', '自立', '降りる', 'オリ'], ['た', '助動詞', '*', 'た', 'タ']])).toBe('densha o orita');
  });

  it('builds counted numbers from the table', () => {
    const roman: [number, string, string][] = [
      [1, '人', 'ヒトリ'], [4, '人', 'ヨニン'], [11, '人', 'ジュウイチニン'], [1, '日', 'イチニチ'], [8, '日', 'ヨウカ'],
      [14, '日', 'ジュウヨッカ'], [20, '日', 'ハツカ'], [31, '日', 'サンジュウイチニチ'], [10, 'つ', 'トオ'], [11, 'つ', ''],
      [6, '回', 'ロッカイ'], [10, '回', 'ジュッカイ'], [11, '回', 'ジュウイッカイ'], [20, '回', 'ニジュッカイ'],
      [100, '回', 'ヒャッカイ'], [1000, '回', 'センカイ'], [1000, '年', 'センネン'], [100, '人', 'ヒャクニン'],
      [3, '本', 'サンボン'], [7, '時', 'シチジ'], [4, '月', 'シガツ'], [20, '歳', 'ハタチ'], [3, 'ヶ月', 'サンカゲツ'],
    ];
    for (const [n, counter, kana] of roman) expect(counterKana(n, counter) ?? '', `${n}${counter}`).toBe(kana);
    expect(counterKana(3, '枝')).toBeNull();
    expect(numberKana(2026)).toBe('ニセンニジュウロク');
    expect(numberKana(1_000_000)).toBe('ヒャクマン');
    expect(numberKana(800)).toBe('ハッピャク');
    expect([parseNumber('２４'), parseNumber('二十四'), parseNumber('百'), parseNumber('1万'), parseNumber('二〇二六'), parseNumber('夢')])
      .toEqual([24, 24, 100, 10000, 2026, null]);
  });

  it('sings the reading printed in brackets after kanji, once', () => {
    expect(rom([
      ['宇宙', '名詞', '一般', '宇宙', 'ウチュウ'], ['(', '名詞', 'サ変接続', '*'], ['そら', '感動詞', '*', 'そら', 'ソラ'], [')', '名詞', 'サ変接続', '*'],
      ['を', '助詞', '格助詞', 'を', 'ヲ'], ['見る', '動詞', '自立', '見る', 'ミル'],
    ])).toBe('sora o miru');
    expect(rom([
      ['本気', '名詞', '一般', '本気', 'ホンキ'], ['（', '記号', '括弧開', '（', '（'], ['マジ', '名詞', '形容動詞語幹', 'マジ', 'マジ'], ['）', '記号', '括弧閉', '）', '）'],
      ['だ', '助動詞', '*', 'だ', 'ダ'],
    ])).toBe('maji da');
    expect(rom([
      ['都会', '名詞', '一般', '都会', 'トカイ'], ['《', '記号', '括弧開', '《', '《'], ['まち', '名詞', '一般', 'まち', 'マチ'], ['》', '記号', '括弧閉', '》', '》'],
    ])).toBe('machi');
    // Brackets that aren't a reading stay: English, or after kana.
    expect(rom([['愛', '名詞', '一般', '愛', 'アイ'], ['(', '名詞', 'サ変接続', '*'], ['ah', '名詞', '一般', '*'], [')', '名詞', 'サ変接続', '*']])).toBe('ai (ah)');
    expect(rom([['ね', '助詞', '終助詞', 'ね', 'ネ'], ['（', '記号', '括弧開', '（', '（'], ['ね', '助詞', '終助詞', 'ね', 'ネ'], ['）', '記号', '括弧閉', '）', '）']])).toBe('ne (ne)');
  });
});

describe('Japanese: one spacing everywhere', () => {
  it('writes 誰か, 何か, 誰も and どこでも as one word', () => {
    expect(rom([['誰', '名詞', '代名詞', '誰', 'ダレ'], ['か', '助詞', '副助詞／並立助詞／終助詞', 'か', 'カ'], ['来', '動詞', '自立', '来る', 'キ'], ['て', '助詞', '接続助詞', 'て', 'テ']])).toBe('dareka kite');
    expect(rom([['何', '名詞', '代名詞', '何', 'ナニ'], ['か', '助詞', '副助詞／並立助詞／終助詞', 'か', 'カ']])).toBe('nanika');
    expect(rom([['誰', '名詞', '代名詞', '誰', 'ダレ'], ['も', '助詞', '係助詞', 'も', 'モ']])).toBe('daremo');
    expect(rom([['どこ', '名詞', '代名詞', 'どこ', 'ドコ'], ['で', '助詞', '格助詞', 'で', 'デ'], ['も', '助詞', '係助詞', 'も', 'モ']])).toBe('dokodemo');
    // どこで without も is "where": two words.
    expect(rom([['どこ', '名詞', '代名詞', 'どこ', 'ドコ'], ['で', '助詞', '格助詞', 'で', 'デ']])).toBe('doko de');
  });

  it('writes でも one way in a line', () => {
    expect(rom([
      ['針', '名詞', '一般', '針', 'ハリ'], ['で', '助詞', '格助詞', 'で', 'デ'], ['も', '助詞', '係助詞', 'も', 'モ'],
      ['なん', '名詞', '代名詞', 'なん', 'ナン'], ['で', '助詞', '格助詞', 'で', 'デ'], ['も', '助詞', '係助詞', 'も', 'モ'],
    ])).toBe('hari demo nandemo');
    expect(rom([['何', '名詞', '代名詞', '何', 'ナニ'], ['で', '助詞', '格助詞', 'で', 'デ'], ['も', '助詞', '係助詞', 'も', 'モ']])).toBe('nandemo');
    expect(rom([['信じ', '動詞', '自立', '信じる', 'シンジ'], ['て', '助詞', '接続助詞', 'て', 'テ'], ['も', '助詞', '係助詞', 'も', 'モ']])).toBe('shinjitemo');
  });

  it('writes なんだ and んだ whole', () => {
    expect(rom([['雨', '名詞', '一般', '雨', 'アメ'], ['な', '助動詞', '*', 'だ', 'ナ'], ['ん', '名詞', '非自立', 'ん', 'ン'], ['だ', '助動詞', '*', 'だ', 'ダ']])).toBe('ame nanda');
    expect(rom([['行く', '動詞', '自立', '行く', 'イク'], ['ん', '名詞', '非自立', 'ん', 'ン'], ['です', '助動詞', '*', 'です', 'デス']])).toBe('iku ndesu');
    expect(rom([['なん', '名詞', '代名詞', 'なん', 'ナン'], ['だ', '助動詞', '*', 'だ', 'ダ']])).toBe('nanda');
    expect(rom([['何', '名詞', '代名詞', '何', 'ナニ'], ['て', '助詞', '格助詞', 'て', 'テ']])).toBe('nante');
  });

  it('attaches the prefixes お and ご, so お is not read as the particle を', () => {
    expect(rom([['お', '接頭詞', '名詞接続', 'お', 'オ'], ['城', '名詞', '一般', '城', 'シロ'], ['を', '助詞', '格助詞', 'を', 'ヲ']])).toBe('oshiro o');
    expect(rom([['ご', '接頭詞', '名詞接続', 'ご', 'ゴ'], ['主人', '名詞', '一般', '主人', 'シュジン']])).toBe('goshujin');
    expect(rom([['第', '接頭詞', '数接続', '第', 'ダイ'], ['一', '名詞', '数', '一', 'イチ']])).toBe('daiichi');
    // 超 as "very" stays apart.
    expect(rom([['超', '接頭詞', '名詞接続', '超', 'チョウ'], ['人気', '名詞', '一般', '人気', 'ニンキ']])).toBe('chou ninki');
  });

  it('attaches さ and げ to an adjective, like 愚かさ', () => {
    expect(rom([['正し', '形容詞', '自立', '正しい', 'タダシ'], ['さ', '名詞', '接尾', 'さ', 'サ']])).toBe('tadashisa');
    expect(rom([['強', '形容詞', '自立', '強い', 'ツヨ'], ['さ', '名詞', '接尾', 'さ', 'サ']])).toBe('tsuyosa');
    expect(rom([['愚か', '名詞', '形容動詞語幹', '愚か', 'オロカ'], ['さ', '名詞', '接尾', 'さ', 'サ']])).toBe('orokasa');
  });

  it('writes a dictionary word with の inside as its three words', () => {
    expect(rom([['雲の上', '名詞', '一般', '雲の上', 'クモノウエ'], ['に', '助詞', '格助詞', 'に', 'ニ']])).toBe('kumo no ue ni');
    expect(rom([['うちの人', '名詞', '一般', 'うちの人', 'ウチノヒト']])).toBe('uchi no hito');
    // Kept whole: a fused name, a demonstrative, a word with no kanji after の.
    expect(rom([['天の川', '名詞', '一般', '天の川', 'アマノガワ']])).toBe('amanogawa');
    expect(rom([['その他', '名詞', '代名詞', 'その他', 'ソノタ']])).toBe('sonota');
    expect(rom([['きのこ', '名詞', '一般', 'きのこ', 'キノコ']])).toBe('kinoko');
  });

  it('keeps shortened helpers whole: てく, てた, てて', () => {
    expect(rom([['消え', '動詞', '自立', '消える', 'キエ'], ['て', '助詞', '接続助詞', 'て', 'テ'], ['く', '動詞', '非自立', 'く', 'ク']])).toBe('kieteku');
    expect(rom([['消え', '動詞', '自立', '消える', 'キエ'], ['て', '助詞', '接続助詞', 'て', 'テ'], ['っ', '動詞', '非自立', 'く', 'ッ'], ['た', '助動詞', '*', 'た', 'タ']])).toBe('kietetta');
    expect(rom([['待っ', '動詞', '自立', '待つ', 'マッ'], ['て', '助詞', '接続助詞', 'て', 'テ'], ['て', '動詞', '非自立', 'てる', 'テ'], ['ね', '助詞', '終助詞', 'ね', 'ネ']])).toBe('mattete ne');
    // A full helper after て stays a word.
    expect(rom([['歩い', '動詞', '自立', '歩く', 'アルイ'], ['て', '助詞', '接続助詞', 'て', 'テ'], ['いく', '動詞', '非自立', 'いく', 'イク']])).toBe('aruite iku');
  });

  it('splits もう from a verb the dictionary misreads as 申す', () => {
    expect(rom([['もうし', '動詞', '自立', 'もうす', 'モウシ'], ['た', '助動詞', '*', 'た', 'タ'], ['ない', '形容詞', '自立', 'ない', 'ナイ']])).toBe('mou shitanai');
    expect(rom([['もうし', '動詞', '自立', 'もうす', 'モウシ'], ['たく', '助動詞', '*', 'たい', 'タク'], ['ない', '助動詞', '*', 'ない', 'ナイ']])).toBe('mou shitakunai');
    // ない after a noun is still its own word.
    expect(rom([['仕方', '名詞', '一般', '仕方', 'シカタ'], ['ない', '形容詞', '自立', 'ない', 'ナイ']])).toBe('shikata nai');
  });

  it('writes 「」 and 『』 as curly quotes', () => {
    expect(rom([
      ['「', '記号', '括弧開', '「'], ['好き', '名詞', '形容動詞語幹', '好き', 'スキ'], ['」', '記号', '括弧閉', '」'],
      ['と', '助詞', '格助詞', 'と', 'ト'], ['言っ', '動詞', '自立', '言う', 'イッ'], ['た', '助動詞', '*', 'た', 'タ'],
    ])).toBe('“suki” to itta');
    expect(rom([['『', '記号', '括弧開', '『'], ['夢', '名詞', '一般', '夢', 'ユメ'], ['』', '記号', '括弧閉', '』']])).toBe('“yume”');
    // A quote closed on this line but opened on the one before.
    expect(rom([['夢', '名詞', '一般', '夢', 'ユメ'], ['」', '記号', '括弧閉', '」']])).toBe('yume”');
  });

  it('parses a line through the spelling fix and the small-kana repair', async () => {
    const seen: string[] = [];
    const parse = async (text: string) => {
      seen.push(text);
      return tok([['一人ぼっち', '名詞', '一般', '一人ぼっち', 'ヒトリボッチ']]);
    };
    expect(romanizeJapaneseTokens(await parseJapaneseLine('ひとりぼっち', parse))).toBe('hitoribotchi');
    expect(seen).toEqual(['一人ぼっち']);
  });
});
