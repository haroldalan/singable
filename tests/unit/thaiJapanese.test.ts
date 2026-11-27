// Ported from Spotify Karaoke 3.1.6 (tests/unit/p1-L1-R-thaiJapanese.test.ts).
// Common single words and invented phrases only (not lyrics of any song).
import { describe, expect, it, vi } from 'vitest';
import { romanizeThaiLine, romanizeThaiWord } from '../../src/background/text/thai';
import { romanizeJapaneseTokens, type JapaneseToken } from '../../src/background/text/japanese';

describe('Thai: RTGS without tone marks', () => {
  it.each([
    ['ฉัน', 'chan'], ['รัก', 'rak'], ['คุณ', 'khun'], ['คืน', 'khuen'], ['สุข', 'suk'], ['ใคร', 'khrai'],
    ['เหมือน', 'muean'], ['อยู่', 'yu'], ['ห่วง', 'huang'], ['สวย', 'suai'], ['ความ', 'khwam'],
    ['แล้ว', 'laeo'], ['เดียว', 'diao'], ['เลย', 'loei'], ['ไทย', 'thai'], ['คน', 'khon'], ['สบาย', 'sabai'],
    ['ถนน', 'thanon'], ['ตลอด', 'talot'], ['เสมอ', 'samoe'], ['จันทร์', 'chan'], ['กรรม', 'kam'], ['จริง', 'ching'],
    ['ทราย', 'sai'], ['ก็', 'ko'], ['โกหก', 'kohok'], ['เพลง', 'phleng'], ['ครอบครัว', 'khropkhrua'],
    ['อังกฤษ', 'angkrit'], ['เเล้ว', 'laeo'], ['โทร', 'tho'], ['ทรมาน', 'thoraman'], ['สวรรค์', 'sawan'],
  ])('%s -> %s', (word, roman) => {
    expect(romanizeThaiWord(word)).toBe(roman);
  });

  it('splits words Thai writes without spaces, repeats ๆ, keeps Latin text', () => {
    expect(romanizeThaiLine('ฉันรักคุณ')).toBe('chan rak khun');
    expect(romanizeThaiLine('ขอให้เธอมีความสุข')).toBe('kho hai thoe mi khwam suk');
    expect(romanizeThaiLine('ช้าๆ ได้ไหม')).toBe('cha cha dai mai');
    expect(romanizeThaiLine('OK ที่รัก!')).toBe('OK thirak!');
  });
});

/** Tokens as kuromoji gives them: [surface, pos, pos_detail_1, basic_form, reading]. */
const tok = (rows: [string, string, string, string, string?][]): JapaneseToken[] =>
  rows.map(([surface_form, pos, pos_detail_1, basic_form, reading]) => ({ surface_form, pos, pos_detail_1, basic_form, reading }));

describe('Japanese: words, not morphemes', () => {
  it('joins a verb with its endings and reads particles as pronounced', () => {
    expect(romanizeJapaneseTokens(tok([
      ['東京', '名詞', '固有名詞', '東京', 'トウキョウ'], ['の', '助詞', '連体化', 'の', 'ノ'],
      ['街', '名詞', '一般', '街', 'マチ'], ['を', '助詞', '格助詞', 'を', 'ヲ'],
      ['歩い', '動詞', '自立', '歩く', 'アルイ'], ['て', '助詞', '接続助詞', 'て', 'テ'],
      ['い', '動詞', '非自立', 'いる', 'イ'], ['た', '助動詞', '*', 'た', 'タ'],
    ]))).toBe('toukyou no machi o aruite ita');
    expect(romanizeJapaneseTokens(tok([
      ['私', '名詞', '代名詞', '私', 'ワタシ'], ['は', '助詞', '係助詞', 'は', 'ハ'],
      ['未来', '名詞', '一般', '未来', 'ミライ'], ['へ', '助詞', '格助詞', 'へ', 'ヘ'],
    ]))).toBe('watashi wa mirai e');
  });

  it('reads だった and a small っ across morphemes correctly', () => {
    expect(romanizeJapaneseTokens(tok([
      ['好き', '名詞', '形容動詞語幹', '好き', 'スキ'], ['だっ', '助動詞', '*', 'だ', 'ダッ'], ['た', '助動詞', '*', 'た', 'タ'],
    ]))).toBe('suki datta');
    expect(romanizeJapaneseTokens(tok([
      ['散っ', '動詞', '自立', '散る', 'チッ'], ['て', '助詞', '接続助詞', 'て', 'テ'], ['いく', '動詞', '非自立', 'いく', 'イク'],
    ]))).toBe('chitte iku');
  });

  it('carries a small っ into the next morpheme, and drops one that ends a word', () => {
    // "natsu cha", "patsu to", "etsu" until 2026-11-23.
    expect(romanizeJapaneseTokens(tok([['なっ', '動詞', '自立', 'なる', 'ナッ'], ['ちゃ', '助詞', '副助詞', 'ちゃ', 'チャ'], ['嫌', '名詞', '形容動詞語幹', '嫌', 'イヤ']]))).toBe('natcha iya');
    expect(romanizeJapaneseTokens(tok([['パッ', '名詞', '一般', 'パッ', 'パッ'], ['と', '助詞', '格助詞', 'と', 'ト'], ['見', '名詞', '一般', '見', 'ミ']]))).toBe('patto mi');
    expect(romanizeJapaneseTokens(tok([['えっ', '感動詞', '*', 'えっ', 'エッ']]))).toBe('e');
  });

  it('reads the は that ends 実は, 本当は, では and こんにちは as "wa"', () => {
    // "jitsuha", "hontouha", "deha", "konnichiha" until 2026-11-23.
    expect(romanizeJapaneseTokens(tok([['実は', '副詞', '一般', '実は', 'ジツハ'], ['僕', '名詞', '代名詞', '僕', 'ボク']]))).toBe('jitsu wa boku');
    expect(romanizeJapaneseTokens(tok([['本当は', '副詞', '一般', '本当は', 'ホントウハ'], ['ね', '助詞', '終助詞', 'ね', 'ネ']]))).toBe('hontou wa ne');
    expect(romanizeJapaneseTokens(tok([['では', '接続詞', '*', 'では', 'デハ'], ['また', '副詞', '助詞類接続', 'また', 'マタ']]))).toBe('de wa mata');
    expect(romanizeJapaneseTokens(tok([['こんにちは', '感動詞', '*', 'こんにちは', 'コンニチハ'], ['世界', '名詞', '一般', '世界', 'セカイ']]))).toBe('konnichiwa sekai');
    expect(romanizeJapaneseTokens(tok([['こんばんは', '感動詞', '*', 'こんばんは', 'コンバンハ']]))).toBe('konbanwa');
    // A noun that ends in は keeps it, and laughter is not the particle.
    expect(romanizeJapaneseTokens(tok([['いろは', '名詞', '一般', 'いろは', 'イロハ']]))).toBe('iroha');
    expect(romanizeJapaneseTokens(tok([['あ', '感動詞', '*', 'あ', 'ア'], ['は', '助詞', '係助詞', 'は', 'ハ'], ['は', '助詞', '係助詞', 'は', 'ハ']]))).toBe('ahaha');
  });

  it('writes ん before b, m and p as "n", and a long katakana o as "oo"', () => {
    // "zembu", "ummei", "sempai", "hiirou", "kouhii" until 2026-11-23.
    expect(romanizeJapaneseTokens(tok([['全部', '名詞', '副詞可能', '全部', 'ゼンブ'], ['運命', '名詞', '一般', '運命', 'ウンメイ'], ['先輩', '名詞', '一般', '先輩', 'センパイ']]))).toBe('zenbu unmei senpai');
    expect(romanizeJapaneseTokens(tok([['今夜', '名詞', '副詞可能', '今夜', 'コンヤ'], ['本気', '名詞', '一般', '本気', 'ホンキ']]))).toBe("kon'ya honki");
    expect(romanizeJapaneseTokens(tok([['ヒーロー', '名詞', '一般', 'ヒーロー', 'ヒーロー'], ['コーヒー', '名詞', '一般', 'コーヒー', 'コーヒー'], ['ストーリー', '名詞', '一般', 'ストーリー', 'ストーリー']]))).toBe('hiiroo koohii sutoorii');
    expect(romanizeJapaneseTokens(tok([['東京', '名詞', '固有名詞', '東京', 'トウキョウ'], ['大きい', '形容詞', '自立', '大きい', 'オオキイ'], ['ケーキ', '名詞', '一般', 'ケーキ', 'ケーキ']]))).toBe('toukyou ookii keeki');
  });

  it('reads 身体 as it is sung', () => {
    expect(romanizeJapaneseTokens(tok([['この', '連体詞', '*', 'この', 'コノ'], ['身体', '名詞', '一般', '身体', 'シンタイ']]))).toBe('kono karada');
  });

  it('joins てる and ば, keeps でしょう apart, joins noun suffixes, keeps punctuation', () => {
    expect(romanizeJapaneseTokens(tok([['愛し', '動詞', '自立', '愛す', 'アイシ'], ['てる', '動詞', '非自立', 'てる', 'テル']]))).toBe('aishiteru');
    expect(romanizeJapaneseTokens(tok([
      ['夢', '名詞', '一般', '夢', 'ユメ'], ['なら', '助動詞', '*', 'だ', 'ナラ'], ['ば', '助詞', '接続助詞', 'ば', 'バ'],
      ['よかっ', '形容詞', '自立', 'よい', 'ヨカッ'], ['た', '助動詞', '*', 'た', 'タ'],
      ['でしょ', '助動詞', '*', 'です', 'デショ'], ['う', '助動詞', '*', 'う', 'ウ'],
    ]))).toBe('yume naraba yokatta deshou');
    expect(romanizeJapaneseTokens(tok([['僕', '名詞', '代名詞', '僕', 'ボク'], ['たち', '名詞', '接尾', 'たち', 'タチ']]))).toBe('bokutachi');
    expect(romanizeJapaneseTokens(tok([
      ['「', '記号', '括弧開', '「'], ['好き', '名詞', '形容動詞語幹', '好き', 'スキ'], ['」', '記号', '括弧閉', '」'],
      ['Baby', '名詞', '固有名詞', '*'], [' ', '記号', '空白', '*'], ['どこ', '名詞', '代名詞', 'どこ', 'ドコ'], ['？', '記号', '一般', '？'],
    ]))).toBe('\u201Csuki\u201D Baby doko?');
  });

  it('reads demonstratives written in kanji: soko, sore, kore, kono', () => {
    // YOASOBI's 咲き誇れ, as the dictionary splits it: 其 has no reading, 処 is read ショ.
    expect(romanizeJapaneseTokens(tok([
      ['夢中', '名詞', '形容動詞語幹', '夢中', 'ムチュウ'], ['で', '助動詞', '*', 'だ', 'デ'], ['生きる', '動詞', '自立', '生きる', 'イキル'],
      ['其', '名詞', '一般', '其'], ['処', '名詞', 'サ変接続', '処', 'ショ'], ['に', '助詞', '格助詞', 'に', 'ニ'],
    ]))).toBe('muchuu de ikiru soko ni');
    expect(romanizeJapaneseTokens(tok([['其', '名詞', '一般', '其'], ['処', '名詞', '一般', '処', 'トコロ'], ['から', '助詞', '格助詞', 'から', 'カラ']]))).toBe('soko kara');
    expect(romanizeJapaneseTokens(tok([['其', '名詞', '一般', '其'], ['所', '名詞', '接尾', '所', 'ショ'], ['で', '助詞', '格助詞', 'で', 'デ']]))).toBe('soko de');
    expect(romanizeJapaneseTokens(tok([['此', '名詞', '一般', '此'], ['所', '名詞', '接尾', '所', 'ショ']]))).toBe('koko');
    expect(romanizeJapaneseTokens(tok([['其', '名詞', '一般', '其'], ['れ', '助動詞', '*', 'れる', 'レ'], ['は', '助詞', '係助詞', 'は', 'ハ']]))).toBe('sore wa');
    expect(romanizeJapaneseTokens(tok([['此', '名詞', '一般', '此'], ['れ', '動詞', '接尾', 'れる', 'レ'], ['から', '助詞', '接続助詞', 'から', 'カラ']]))).toBe('kore kara');
    expect(romanizeJapaneseTokens(tok([['此', '名詞', '一般', '此'], ['の', '助詞', '連体化', 'の', 'ノ'], ['空', '名詞', '一般', '空', 'ソラ']]))).toBe('kono sora');
    // The ones the dictionary reads right are left to it.
    expect(romanizeJapaneseTokens(tok([['何処', '名詞', '代名詞', '何処', 'ドコ'], ['へ', '助詞', '格助詞', 'へ', 'ヘ']]))).toBe('doko e');
    expect(romanizeJapaneseTokens(tok([['此処', '名詞', '一般', '此処', 'ココ'], ['彼処', '名詞', '代名詞', '彼処', 'アソコ']]))).toBe('koko asoko');
  });

  it('reads counted people as lyrics do: hitori, futari', () => {
    // The dictionary splits them into digit + counter: ニ + ニン.
    expect(romanizeJapaneseTokens(tok([
      ['二', '名詞', '数', '二', 'ニ'], ['人', '名詞', '接尾', '人', 'ニン'], ['だけ', '助詞', '副助詞', 'だけ', 'ダケ'],
      ['の', '助詞', '連体化', 'の', 'ノ'], ['空', '名詞', '一般', '空', 'ソラ'],
    ]))).toBe('futari dake no sora');
    expect(romanizeJapaneseTokens(tok([['一', '名詞', '数', '一', 'イチ'], ['人', '名詞', '接尾', '人', 'ニン'], ['で', '助詞', '格助詞', 'で', 'デ']]))).toBe('hitori de');
    expect(romanizeJapaneseTokens(tok([['二人', '名詞', '一般', '二人', 'ニニン']]))).toBe('futari');
    // Other counts keep the dictionary's reading.
    expect(romanizeJapaneseTokens(tok([['三', '名詞', '数', '三', 'サン'], ['人', '名詞', '接尾', '人', 'ニン']]))).toBe('sannin');
  });

  it('keeps English punctuation tight in a mixed line', () => {
    expect(romanizeJapaneseTokens(tok([
      ['涙', '名詞', '一般', '涙', 'ナミダ'], ['uneasy', '名詞', '一般', '*'], ['(', '名詞', 'サ変接続', '*'],
      ['heart', '名詞', '一般', '*'], [')', '名詞', 'サ変接続', '*'], ['you', '名詞', '一般', '*'], [',', '名詞', 'サ変接続', '*'], ['I', '名詞', '一般', '*'],
    ]))).toBe('namida uneasy (heart) you, I');
  });

  it('writes long vowels as letters, and joins passive endings to their verb', () => {
    expect(romanizeJapaneseTokens(tok([['ミルキー', '名詞', '一般', 'ミルキー', 'ミルキー'], ['ウェイ', '名詞', '一般', 'ウェイ', 'ウェイ']]))).toBe('mirukii wei');
    expect(romanizeJapaneseTokens(tok([
      ['ひか', '動詞', '自立', 'ひく', 'ヒカ'], ['れ', '動詞', '接尾', 'れる', 'レ'], ['ない', '助動詞', '*', 'ない', 'ナイ'],
    ]))).toBe('hikarenai');
  });

  it('leaves a kanji the dictionary has no reading for as written', () => {
    expect(romanizeJapaneseTokens(tok([['昏', '名詞', '一般', '*'], ['い', '形容詞', '自立', 'い', 'イ']]))).toContain('昏');
  });
});
