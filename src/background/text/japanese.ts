// Japanese romanization by word, the way lyric sites write it:
// "君を愛してる" -> "kimi o aishiteru", "東京の街を歩いていた" -> "toukyou no machi o aruite ita".
// Ported from Spotify Karaoke 3.1.6 (lib/lyrics/japaneseRomanizer.ts).
//
// kuromoji splits a line into morphemes with readings. Morphemes of one word are joined
// before romanizing (a verb with its endings: 歩い+て, い+た; a noun with its suffix:
// 僕+たち). Particles stay separate and are read as pronounced (は wa, へ e, を o). A kanji
// the dictionary has no reading for is left as written; romanize.ts asks Google for those
// lines.
//
// The dictionary (~17 MB) is fetched from jsDelivr on first use and kept by the HTTP cache.
import Kuroshiro from '@sglkc/kuroshiro';
import KuromojiAnalyzer from '@sglkc/kuroshiro-analyzer-kuromoji';
import { counterKana, isCounter, numberKana, parseNumber } from './japaneseNumbers';

export const DICT_PATH = 'https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/';
/** How long one romanization waits for the dictionary; the download continues in the background. */
export const DICT_WAIT_MS = 20_000;

export interface JapaneseToken {
  surface_form: string;
  pos: string;
  pos_detail_1: string;
  basic_form: string;
  reading?: string;
}

interface Analyzer {
  parse(text: string): Promise<JapaneseToken[]>;
}

let analyzerReady: Promise<Analyzer> | null = null;

function loadAnalyzer(): Promise<Analyzer> {
  if (!analyzerReady) {
    analyzerReady = (async () => {
      const analyzer = new KuromojiAnalyzer({ dictPath: DICT_PATH }) as unknown as Analyzer & { init(): Promise<void> };
      await analyzer.init();
      return analyzer;
    })();
    analyzerReady.catch(() => { analyzerReady = null; }); // retried on the next call
  }
  return analyzerReady;
}

/** The analyzer, or a rejection when the dictionary isn't loaded within waitMs. */
export async function japaneseAnalyzer(waitMs = DICT_WAIT_MS): Promise<Analyzer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      loadAnalyzer(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Japanese dictionary not loaded after ${waitMs} ms`)), waitMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const PARTICLE_SOUND: Record<string, string> = { は: 'wa', へ: 'e', を: 'o' };
/** Japanese quote brackets become curly quotes: straight ASCII quotes read like code. */
const PUNCTUATION: Record<string, string> = {
  '、': ',', '。': '.', '！': '!', '？': '?', '・': ' ', '「': '“', '」': '”', '『': '“', '』': '”',
  '（': '(', '）': ')', '〜': '~', '～': '~', '…': '...', '：': ':',
};

const isVerbLike = (t: JapaneseToken | undefined): boolean =>
  !!t && (t.pos === '動詞' || t.pos === '形容詞' || t.pos === '助動詞');

/**
 * A small kana or a long-vowel bar can't start a word: it belongs to the sound before it
 * (うっせ+ぇ "ussee", すげ+ー "sugee"). The dictionary splits slang there.
 */
const SMALL_START = /^[ぁぃぅぇぉゃゅょゎァィゥェォャュョヮー]+/;
const toKatakana = (s: string) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
const isKana = (s: string) => /^[ぁ-ゖァ-ヺー]+$/.test(s);
const isKanji = (s: string) => /^[\p{Script=Han}々〆]+$/u.test(s);

/** Words of asking; with か, も or でも they make one word: dareka, nanimo, dokodemo. */
const INTERROGATIVES = new Set(['誰', 'だれ', '何', 'なに', 'なん', 'いつ', 'どこ', '何処', 'どれ', 'どちら', 'どっち', 'なぜ', '何故', 'どう']);
const isInterrogative = (t: JapaneseToken | undefined): boolean =>
  !!t && (t.pos === '名詞' || t.pos === '副詞') && INTERROGATIVES.has(t.surface_form);
/** 何 read "nan" (before で, だ, て, と): it makes one word with what follows ("nande", "nanda"). */
const isNan = (t: JapaneseToken | undefined): boolean =>
  !!t && (t.surface_form === 'なん' || (t.surface_form === '何' && t.reading === 'ナン')) && t.pos === '名詞';
const isCopula = (t: JapaneseToken) => t.pos === '助動詞' && (t.basic_form === 'だ' || t.basic_form === 'です');
/** The explanatory ん (行くんだ, 好きなんだ). */
const isExplanatoryN = (t: JapaneseToken | undefined): boolean => !!t && t.surface_form === 'ん' && t.pos === '名詞';
/** An adjective cut to its stem before a suffix: 正し(さ), 強(さ), 悲し(げ). */
const isAdjectiveStem = (t: JapaneseToken): boolean =>
  t.pos === '形容詞' && t.basic_form.endsWith('い') && t.surface_form === t.basic_form.slice(0, -1);
/** Helpers that lost their first sound (ていく → てく, ている → てる, ておく → とく). */
const CONTRACTED_HELPERS = new Set(['く', 'てる', 'でる', 'とく', 'どく', 'ちゃう', 'じゃう']);
const vowelOf = (kana: string): string => hepburn(kana.slice(-1)).slice(-1);

/** Whether token t belongs to the word before it. */
function joinsPrevious(t: JapaneseToken, prev: JapaneseToken | undefined, next: JapaneseToken | undefined): boolean {
  if (!prev || prev.pos === '記号') return false;
  if (SMALL_START.test(t.surface_form)) return true;
  // A vowel drawn out in slang, written full size: うっせ+え "ussee", すげ+え "sugee".
  if (t.pos === 'フィラー' && /^[あいうえおアイウエオ]$/.test(t.surface_form) && isVerbLike(prev) &&
      vowelOf(tokenKana(prev)) === vowelOf(t.surface_form)) return true;
  // A prefix belongs to its word: お+城 "oshiro" (not "o shiro", read as を), 第+一 "daiichi".
  // 超 as "very" is written apart ("chou kawaii").
  if (prev.pos === '接頭詞' && prev.surface_form !== '超' && (t.pos === '名詞' || t.pos === '動詞')) return true;
  // The explanatory ん with what it explains: な+ん+だ "nanda", ん+だ "nda", ん+です "ndesu".
  if (isExplanatoryN(t) && prev.pos === '助動詞' && prev.surface_form === 'な') return true;
  if (isCopula(t) && isExplanatoryN(prev)) return true;
  // 何 read "nan": "nande", "nanda", "nante", "nanto".
  if (isNan(prev) && (isCopula(t) || (t.pos === '助詞' && ['で', 'て', 'と'].includes(t.surface_form)))) return true;
  // Words of asking with か or も: dareka, nanika, daremo; with でも: dokodemo, itsudemo.
  if (t.pos === '助詞' && (t.surface_form === 'か' || t.surface_form === 'も') && isInterrogative(prev)) return true;
  if (t.pos === '助詞' && t.surface_form === 'で' && next?.surface_form === 'も' && isInterrogative(prev)) return true;
  // でも is one word wherever it comes (針でも "hari demo", 見ても "mitemo"), never "de mo".
  if (t.pos === '助詞' && t.surface_form === 'も' && (prev.pos === '助詞' || prev.pos === '助動詞') &&
      (prev.surface_form === 'で' || (prev.surface_form === 'て' && prev.pos_detail_1 === '接続助詞'))) return true;
  // Verb and adjective endings (会い+ましょ+う, 忘れ+ない). After a noun (好き+だった) they stay
  // apart, as do the copulas です and だ, though their own endings join (だっ+た).
  if (t.pos === '助動詞') {
    if (isCopula(t)) return false;
    return isVerbLike(prev);
  }
  // ない after a verb form is its negative, even where the dictionary calls it an adjective (した+ない).
  if (t.pos === '形容詞' && t.basic_form === 'ない') return isVerbLike(prev);
  // Connectives: 歩い+て, 叫ん+で, なら+ば.
  if (t.pos === '助詞' && t.pos_detail_1 === '接続助詞' && ['て', 'で', 'ば'].includes(t.surface_form)) return isVerbLike(prev);
  // A helper shortened after て is one word with it: 奪われて+く "ubawareteku" (ていく),
  // 消えて+っ+た "kietetta", 待って+て "mattete" (ている).
  if (t.pos === '動詞' && t.pos_detail_1 === '非自立' && CONTRACTED_HELPERS.has(t.basic_form) &&
      prev.pos === '助詞' && prev.pos_detail_1 === '接続助詞' && (prev.surface_form === 'て' || prev.surface_form === 'で')) return true;
  // Contracted helpers join the verb (愛し+てる); a helper verb after て stays a word of its
  // own (歩いて いた, 教えて くれた), and so does ください.
  if ((t.pos === '動詞' || t.pos === '形容詞') && t.pos_detail_1 === '非自立') {
    return isVerbLike(prev) && t.basic_form !== 'くださる';
  }
  // Passive / potential / causative endings: ひか+れ+ない ("hikarenai").
  if (t.pos === '動詞' && t.pos_detail_1 === '接尾') return isVerbLike(prev);
  // Suffixes: 僕+たち, and さ or げ after an adjective's stem: 正し+さ "tadashisa", like 愚か+さ.
  if (t.pos === '名詞' && t.pos_detail_1 === '接尾') return prev.pos === '名詞' || isAdjectiveStem(prev);
  return false;
}

const tokenKana = (t: JapaneseToken) => (t.reading && t.reading !== '*' ? t.reading : t.surface_form);
/** Long vowels as plain letters, the way lyric sites write them: "mirukii", "toukyou" (not ī, ō). */
const LONG_VOWELS: Record<string, string> = {
  'ā': 'aa', 'ī': 'ii', 'ū': 'uu', 'ē': 'ee', 'ō': 'ou',
  'Ā': 'Aa', 'Ī': 'Ii', 'Ū': 'Uu', 'Ē': 'Ee', 'Ō': 'Ou',
};
function hepburn(kana: string): string {
  return (Kuroshiro as unknown as { Util: { kanaToRomaji(s: string, system: string): string } }).Util
    .kanaToRomaji(kana, 'hepburn')
    .replace(/[āīūēōĀĪŪĒŌ]/g, (c) => LONG_VOWELS[c]);
}
/** ん before b, m and p: written "n" as lyric sites write it ("zenbu", "unmei", "senpai"), not the older "m". */
const N_BEFORE_BMP = /[んン](?=[ば-ぽま-もバ-ポマ-モ])/;
/** A long-vowel bar after an o sound is a second o ("hiiroo", "koohii"): only おう is "ou". */
const O_THEN_BAR = /([おこそとのほもよろをごぞどぼぽょぉオコソトノホモヨロヲゴゾドボポョォ])(ー+)/g;
/** A small っ that ends a word is a catch in the voice, not a sound to write ("えっ" is "e"). */
const FINAL_SOKUON = /[っッ]+$/;
const kanaToRomaji = (kana: string): string =>
  kana
    .replace(FINAL_SOKUON, '')
    .replace(O_THEN_BAR, (_m, o: string, bars: string) => o + 'オ'.repeat(bars.length))
    .split(N_BEFORE_BMP)
    .map(hepburn)
    .join('n');

/**
 * Counted people: the dictionary reads 一人 and 二人 digit by digit ("ichinin", "ninin").
 * In lyrics they are almost always hitori and futari (seen live on a J-pop song, 2026-11-10).
 * Split in two (一+人) they are read with the other counters (japaneseNumbers.ts).
 */
const PEOPLE: Record<string, string> = { 一人: 'ヒトリ', 二人: 'フタリ' };
/** Words sung with another reading than the dictionary's first: 身体 is "karada" in lyrics, not "shintai". */
const SUNG: Record<string, string> = { 身体: 'カラダ' };
/**
 * Demonstratives written in kanji. The dictionary has no reading for 其 or 此 alone and splits
 * the word: 其処 comes out "其 sho" (YOASOBI's 咲き誇れ, 2026-11-27), 其れ "其 re". 此処, 彼処,
 * 何処, 何故 and 何時 it already reads right.
 */
const DEMONSTRATIVE: Record<string, [reading: string, pos: string, detail: string]> = {
  其処: ['ソコ', '名詞', '代名詞'], 其所: ['ソコ', '名詞', '代名詞'], 此所: ['ココ', '名詞', '代名詞'],
  其れ: ['ソレ', '名詞', '代名詞'], 此れ: ['コレ', '名詞', '代名詞'], 此の: ['コノ', '連体詞', '*'],
};
/**
 * 良い is sung "ii", like いい ("ii ka", "ii ko", 気持ち良い "kimochi ii"). Its other forms keep
 * "yo" (良く, 良かった), and so do the set phrases where it is "yoi": 心地良い, 程良い, 仲良い.
 */
const YOI_AFTER = ['居心地', '心地', '程', '仲'];
const readsIi = (t: JapaneseToken, prev: JapaneseToken | undefined): boolean =>
  t.pos === '形容詞' && t.surface_form.endsWith('良い') && !!t.reading?.endsWith('ヨイ') &&
  !YOI_AFTER.some((w) => t.surface_form === w + '良い' || (t.surface_form === '良い' && prev?.surface_form === w));
/**
 * A dictionary word with の inside (雲の上, うちの人): written as the three words it is, "kumo
 * no ue", "uchi no hito". The part after の starts with a kanji (not きのこ); the part before
 * is kanji or two kana or more (not この間, その他).
 */
const NO_COMPOUND = /^([\p{Script=Han}々]+|[\u3041-\u3096\u30A1-\u30FAー]{2,})の([\p{Script=Han}々][^の]*)$/u;
/** A voiced first sound after の marks a fused name (天の川 "amanogawa"): kept whole. */
const VOICED_START = /^[ガギグゲゴザジズゼゾダヂヅデドバビブベボ]/;
const OPEN_BRACKET = new Set(['(', '（', '《']);
const CLOSE_BRACKET = new Set([')', '）', '》']);
const isNumberToken = (t: JapaneseToken | undefined): boolean =>
  !!t && t.pos === '名詞' && t.pos_detail_1 === '数' && parseNumber(t.surface_form) !== null;

/**
 * A word spelled in kana that the dictionary only knows in kanji, and splits into nonsense:
 * ひとりぼっち comes out "hitori botchi", and before の "botchinojin". Applied to the line
 * before it is parsed.
 */
const KANA_SPELLINGS: [RegExp, string][] = [[/ひとりぼっち/g, '一人ぼっち']];
export const prepareJapaneseLine = (line: string): string =>
  KANA_SPELLINGS.reduce((s, [from, to]) => s.replace(from, to), line);

/**
 * Lyrics that print the sung reading in brackets after kanji (都会(まち), 本気(マジ)): the
 * kanji are read as the bracket says, and the bracket isn't written again. Returns the index
 * of the closing bracket when it applied.
 */
function furigana(tokens: JapaneseToken[], i: number, out: JapaneseToken[]): number | null {
  if (!OPEN_BRACKET.has(tokens[i]!.surface_form)) return null;
  let j = i + 1;
  while (j < tokens.length && j <= i + 12 && !CLOSE_BRACKET.has(tokens[j]!.surface_form)) j++;
  if (j >= tokens.length || !CLOSE_BRACKET.has(tokens[j]!.surface_form)) return null;
  const reading = tokens.slice(i + 1, j).map((t) => t.surface_form).join('');
  if (!reading || !isKana(reading)) return null;
  let k = out.length;
  while (k > 0 && out[k - 1]!.pos !== '記号' && isKanji(out[k - 1]!.surface_form)) k--;
  const run = out.slice(k);
  const kanji = run.map((t) => t.surface_form).join('');
  // A reading has at least one kana for every two kanji and at most four for each.
  if (!kanji || reading.length > kanji.length * 4 || reading.length * 2 < kanji.length) return null;
  const one = run.length === 1 ? run[0]! : undefined;
  out.splice(k, run.length, {
    surface_form: kanji, pos: one?.pos ?? '名詞', pos_detail_1: one?.pos_detail_1 ?? '一般', basic_form: kanji, reading: toKatakana(reading),
  });
  return j;
}

/**
 * A number before a counter, read as one word the way it's sung: 1番 "ichiban", 三日 "mikka".
 * Returns the index of the counter when it applied.
 */
function countedNumber(tokens: JapaneseToken[], i: number, out: JapaneseToken[]): number | null {
  let j = i;
  while (isNumberToken(tokens[j])) j++;
  const counter = tokens[j];
  if (j === i || !counter) return null;
  const digits = tokens.slice(i, j).map((t) => t.surface_form).join('');
  const n = parseNumber(digits);
  if (n === null) return null;
  // After digits the dictionary takes some counters for words of their own: 7月 is 7 + 月
  // "tsuki" (moon), as the noun, so "7 tsuki no sora" (2026-12-11). Written in kanji (七月) or
  // full-width digits it has them as one word. A counter after digits is that counter.
  const isCounterToken = (counter.pos === '名詞' && counter.pos_detail_1 === '接尾') || counter.surface_form === 'つ' ||
    (counter.pos === '名詞' && isCounter(counter.surface_form) && /[0-9\uFF10-\uFF19]/.test(digits));
  if (!isCounterToken) return null;
  let reading: string | null;
  // 十分 written in kanji is "juubun" (enough); ten minutes is written 10分.
  if (digits === '十' && counter.surface_form === '分') reading = 'ジュウブン';
  else if (isCounter(counter.surface_form)) reading = counterKana(n, counter.surface_form);
  // Digits before another counter: the number read out, the counter as the dictionary has it (5秒).
  else reading = /[0-9０-９]/.test(digits) ? numberKana(n) + tokenKana(counter) : null;
  if (!reading) return null;
  const surface = digits + counter.surface_form;
  out.push({ surface_form: surface, pos: '名詞', pos_detail_1: '数', basic_form: surface, reading });
  return j;
}

/**
 * A word that ends in the particle は, which the dictionary holds as one word and reads "ha":
 * 実は, 本当は, では, または, あるいは, こんにちは. The は is "wa".
 */
const endsInWa = (t: JapaneseToken): boolean =>
  (t.pos === '副詞' || t.pos === '接続詞' || t.pos === '感動詞') &&
  t.surface_form.length >= 2 && t.surface_form.endsWith('は') && !/^は+$/.test(t.surface_form) && !!t.reading?.endsWith('ハ');

function withLyricReadings(tokens: JapaneseToken[]): JapaneseToken[] {
  const out: JapaneseToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const next = tokens[i + 1];
    const prev = out[out.length - 1];
    const pair = next ? t.surface_form + next.surface_form : '';
    const skipTo = furigana(tokens, i, out) ?? countedNumber(tokens, i, out);
    if (skipTo !== null) {
      i = skipTo;
      continue;
    }
    const compound = t.pos === '名詞' && t.pos_detail_1 !== '固有名詞' && t.reading ? NO_COMPOUND.exec(t.surface_form) : null;
    const readings = compound ? t.reading!.split('ノ') : [];
    if (DEMONSTRATIVE[pair] && /^[其此]$/.test(t.surface_form)) {
      const [reading, pos, detail] = DEMONSTRATIVE[pair];
      out.push({ surface_form: pair, pos, pos_detail_1: detail, basic_form: pair, reading });
      i++;
    } else if (PEOPLE[t.surface_form]) {
      out.push({ ...t, reading: PEOPLE[t.surface_form] });
    } else if (t.surface_form === '降り' && t.reading === 'オリ' && next?.pos === '動詞' && next.surface_form.startsWith('止')) {
      // 降り止む (the rain stops) is 降る "furu", which the dictionary only has as one word in its
      // other compounds (降り続く, 降り注ぐ); split, it reads 降りる "oriru" (Lemon: "ori yamu").
      out.push({ ...t, basic_form: '降る', reading: 'フリ' });
    } else if (SUNG[t.surface_form]) {
      out.push({ ...t, reading: SUNG[t.surface_form] });
    } else if (readsIi(t, prev)) {
      // A compound keeps its parts apart: 気持ち良い "kimochi ii", as 気持ち いい.
      const head = t.surface_form.slice(0, -2);
      if (head) out.push({ ...t, surface_form: head, pos: '名詞', pos_detail_1: '一般', basic_form: head, reading: t.reading!.slice(0, -2) });
      out.push({ ...t, surface_form: '良い', basic_form: '良い', reading: 'イイ' });
    } else if (t.surface_form === '何' && t.pos === '名詞' && next && ['で', 'だ', 'て', 'と', 'です'].includes(next.surface_form)) {
      out.push({ ...t, reading: 'ナン' });
    } else if (t.surface_form === '人' && t.pos_detail_1 === '接尾' && prev?.surface_form.endsWith('の')) {
      // 人 after の is "hito", a word of its own (…の人 "no hito"), not the suffix "jin".
      out.push({ ...t, pos_detail_1: '一般', reading: 'ヒト' });
    } else if (t.pos === '動詞' && t.basic_form === 'もうす' && /^もう./.test(t.surface_form)) {
      // 申す in kana is almost never sung; it is もう before する: もう+したない, not もうし+た+ない.
      const rest = t.surface_form.slice(2);
      out.push({ surface_form: 'もう', pos: '副詞', pos_detail_1: '一般', basic_form: 'もう', reading: 'モウ' });
      out.push({ surface_form: rest, pos: '動詞', pos_detail_1: '自立', basic_form: 'する', reading: toKatakana(rest) });
    } else if (compound && readings.length === 2 && readings[0] && readings[1] && !VOICED_START.test(readings[1])) {
      out.push({ surface_form: compound[1]!, pos: '名詞', pos_detail_1: '一般', basic_form: compound[1]!, reading: readings[0] });
      out.push({ surface_form: 'の', pos: '助詞', pos_detail_1: '連体化', basic_form: 'の', reading: 'ノ' });
      out.push({ surface_form: compound[2]!, pos: '名詞', pos_detail_1: '一般', basic_form: compound[2]!, reading: readings[1] });
    } else out.push(t);
  }
  return out;
}

/**
 * Tokens with every small kana (or long-vowel bar) that starts one moved onto the word before
 * it, and the rest of that token parsed again: うっせ | ぇうっせぇわ becomes
 * うっせぇ | うっせぇ | わ.
 */
export async function repairSmallKana(
  tokens: JapaneseToken[], parse: (text: string) => Promise<JapaneseToken[]>, depth = 0,
): Promise<JapaneseToken[]> {
  const out: JapaneseToken[] = [];
  for (const t of tokens) {
    const prev = out[out.length - 1];
    const lead = SMALL_START.exec(t.surface_form)?.[0];
    if (!lead || !prev || prev.pos === '記号') {
      out.push(t);
      continue;
    }
    out[out.length - 1] = { ...prev, surface_form: prev.surface_form + lead, reading: tokenKana(prev) + toKatakana(lead) };
    const rest = t.surface_form.slice(lead.length);
    if (!rest) continue;
    if (depth >= 8) out.push({ ...t, surface_form: rest, basic_form: rest, reading: undefined });
    else out.push(...(await repairSmallKana(await parse(rest), parse, depth + 1)));
  }
  return out;
}

/** Romanizes one tokenized line. */
export function romanizeJapaneseTokens(input: JapaneseToken[]): string {
  const tokens = withLyricReadings(input);
  const words: string[] = [];
  let kana = '';
  let opener = ''; // an opening quote or bracket, written before the next word
  const push = (word: string) => {
    words.push(opener + word);
    opener = '';
  };
  const flush = () => {
    if (kana) push(kanaToRomaji(kana));
    kana = '';
  };
  let prev: JapaneseToken | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.pos === '記号') {
      flush();
      if (!/^\s+$/.test(t.surface_form)) {
        const p = PUNCTUATION[t.surface_form] ?? t.surface_form;
        if (p === '"' && words.join(' ').split('"').length % 2 === 1) opener += p;
        else if (p === '(' || p === '“') opener += p;
        else if (p.trim() === '') { /* ・ separates words */ }
        else if (words.length) words[words.length - 1] += p;
        else push(p);
      }
      prev = t;
      continue;
    }
    // は beside another は is laughter ("ahaha"), not the particle.
    const laughter = t.surface_form === 'は' && (prev?.surface_form === 'は' || tokens[i + 1]?.surface_form === 'は');
    // A word can't end in a small っ: what follows belongs to it (なっ+ちゃ "natcha", パッ+と "patto").
    if (!joinsPrevious(t, prev, tokens[i + 1]) && !laughter && !/[っッ]$/.test(kana)) flush();
    const particle = t.pos === '助詞' && !laughter ? PARTICLE_SOUND[t.surface_form] : undefined;
    if (particle) {
      flush();
      push(particle);
    } else if (endsInWa(t)) {
      kana += t.reading!.slice(0, -1);
      // A greeting is one word ("konnichiwa"); elsewhere the は is the particle it was ("jitsu wa").
      if (t.pos === '感動詞') kana += 'ワ';
      else {
        flush();
        push('wa');
      }
    } else kana += laughter ? 'ハ' : tokenKana(t);
    prev = t;
  }
  flush();
  if (opener) push('');
  return words
    .join(' ')
    .replace(/\s+/g, ' ')
    // ASCII punctuation in a mixed line comes through as words of its own: "you , I", "( uneasy".
    .replace(/\s+([,.!?;:)\]}”])/g, '$1')
    .replace(/([(\[{“])\s+/g, '$1')
    .trim();
}

/** Parses one line into words the romanizer can join (see prepareJapaneseLine and repairSmallKana). */
export async function parseJapaneseLine(line: string, parse: (text: string) => Promise<JapaneseToken[]>): Promise<JapaneseToken[]> {
  return repairSmallKana(await parse(prepareJapaneseLine(line)), parse);
}

/** Romanizes Japanese lines. Rejects when the dictionary can't be loaded in time. */
export async function romanizeJapanese(lines: string[], waitMs = DICT_WAIT_MS): Promise<string[]> {
  const analyzer = await japaneseAnalyzer(waitMs);
  const parse = (text: string) => analyzer.parse(text);
  return Promise.all(lines.map(async (line) => (!/\p{L}/u.test(line) ? line : romanizeJapaneseTokens(await parseJapaneseLine(line, parse)))));
}
