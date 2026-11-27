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
const PUNCTUATION: Record<string, string> = {
  '、': ',', '。': '.', '！': '!', '？': '?', '・': ' ', '「': '"', '」': '"', '『': '"', '』': '"',
  '（': '(', '）': ')', '〜': '~', '～': '~', '…': '...', '：': ':',
};

const isVerbLike = (t: JapaneseToken | undefined): boolean =>
  !!t && (t.pos === '動詞' || t.pos === '形容詞' || t.pos === '助動詞');

/** Whether token t belongs to the word before it. */
function joinsPrevious(t: JapaneseToken, prev: JapaneseToken | undefined): boolean {
  if (!prev || prev.pos === '記号') return false;
  // Verb and adjective endings (会い+ましょ+う, 忘れ+ない). After a noun (好き+だった) they stay
  // apart, as do the copulas です and だ, though their own endings join (だっ+た).
  if (t.pos === '助動詞') {
    if (t.basic_form === 'です' || t.basic_form === 'だ') return false;
    return isVerbLike(prev);
  }
  // Connectives: 歩い+て, 叫ん+で, なら+ば.
  if (t.pos === '助詞' && t.pos_detail_1 === '接続助詞' && ['て', 'で', 'ば'].includes(t.surface_form)) return isVerbLike(prev);
  // Contracted helpers join the verb (愛し+てる); a helper verb after て stays a word of its
  // own (歩いて いた, 教えて くれた), and so does ください.
  if ((t.pos === '動詞' || t.pos === '形容詞') && t.pos_detail_1 === '非自立') {
    return isVerbLike(prev) && t.basic_form !== 'くださる';
  }
  // Passive / potential / causative endings: ひか+れ+ない ("hikarenai").
  if (t.pos === '動詞' && t.pos_detail_1 === '接尾') return isVerbLike(prev);
  // Suffixes: 僕+たち.
  if (t.pos === '名詞' && t.pos_detail_1 === '接尾') return prev.pos === '名詞';
  return false;
}

const tokenKana = (t: JapaneseToken) => (t.reading && t.reading !== '*' ? t.reading : t.surface_form);
/** Long vowels as plain letters, the way lyric sites write them: "mirukii", "toukyou" (not ī, ō). */
const LONG_VOWELS: Record<string, string> = {
  '\u0101': 'aa', '\u012B': 'ii', '\u016B': 'uu', '\u0113': 'ee', '\u014D': 'ou',
  '\u0100': 'Aa', '\u012A': 'Ii', '\u016A': 'Uu', '\u0112': 'Ee', '\u014C': 'Ou',
};
const hepburn = (kana: string): string =>
  (Kuroshiro as unknown as { Util: { kanaToRomaji(s: string, system: string): string } }).Util
    .kanaToRomaji(kana, 'hepburn')
    .replace(/[\u0101\u012B\u016B\u0113\u014D\u0100\u012A\u016A\u0112\u014C]/g, (c) => LONG_VOWELS[c]);
/** ん before b, m and p: written "n" as lyric sites write it ("zenbu", "unmei", "senpai"), not the older "m". */
const N_BEFORE_BMP = /[\u3093\u30F3](?=[\u3070-\u307D\u307E-\u3082\u30D0-\u30DD\u30DE-\u30E2])/;
/** A long-vowel bar after an o sound is a second o ("hiiroo", "koohii"): only おう is "ou". */
const O_THEN_BAR = /([\u304A\u3053\u305D\u3068\u306E\u307B\u3082\u3088\u308D\u3092\u3054\u305E\u3069\u307C\u307D\u3087\u3049\u30AA\u30B3\u30BD\u30C8\u30CE\u30DB\u30E2\u30E8\u30ED\u30F2\u30B4\u30BE\u30C9\u30DC\u30DD\u30E7\u30A9])(\u30FC+)/g;
/** A small っ that ends a word is a catch in the voice, not a sound to write ("えっ" is "e"). */
const FINAL_SOKUON = /[\u3063\u30C3]+$/;
const kanaToRomaji = (kana: string): string =>
  kana
    .replace(FINAL_SOKUON, '')
    .replace(O_THEN_BAR, (_m, o: string, bars: string) => o + '\u30AA'.repeat(bars.length))
    .split(N_BEFORE_BMP)
    .map(hepburn)
    .join('n');

/**
 * Counted people: the dictionary reads 一人 and 二人 digit by digit ("ichinin", "ninin").
 * In lyrics they are almost always hitori and futari (seen live on a J-pop song, 2026-11-10).
 */
const PEOPLE: Record<string, string> = { 一人: 'ヒトリ', 二人: 'フタリ', ひとり: 'ヒトリ', ふたり: 'フタリ' };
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
 * A word that ends in the particle は, which the dictionary holds as one word and reads "ha":
 * 実は, 本当は, では, または, あるいは, こんにちは. The は is "wa".
 */
const endsInWa = (t: JapaneseToken): boolean =>
  (t.pos === '副詞' || t.pos === '接続詞' || t.pos === '感動詞') &&
  t.surface_form.length >= 2 && t.surface_form.endsWith('は') && !/^は+$/.test(t.surface_form) && !!t.reading?.endsWith('ハ');

function withLyricReadings(tokens: JapaneseToken[]): JapaneseToken[] {
  const out: JapaneseToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const pair = tokens[i + 1] ? t.surface_form + tokens[i + 1].surface_form : '';
    if (PEOPLE[pair] && /^[一二]$/.test(t.surface_form)) {
      out.push({ surface_form: pair, pos: '名詞', pos_detail_1: '一般', basic_form: pair, reading: PEOPLE[pair] });
      i++;
    } else if (DEMONSTRATIVE[pair] && /^[其此]$/.test(t.surface_form)) {
      const [reading, pos, detail] = DEMONSTRATIVE[pair];
      out.push({ surface_form: pair, pos, pos_detail_1: detail, basic_form: pair, reading });
      i++;
    } else if (PEOPLE[t.surface_form] && /^[一二]人$/.test(t.surface_form)) {
      out.push({ ...t, reading: PEOPLE[t.surface_form] });
    } else if (SUNG[t.surface_form]) {
      out.push({ ...t, reading: SUNG[t.surface_form] });
    } else out.push(t);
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
        else if (p === '(') opener += p;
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
    if (!joinsPrevious(t, prev) && !laughter && !/[\u3063\u30C3]$/.test(kana)) flush();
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
    .replace(/\s+([,.!?;:)\]}])/g, '$1')
    .replace(/([(\[{])\s+/g, '$1')
    .trim();
}

/** Romanizes Japanese lines. Rejects when the dictionary can't be loaded in time. */
export async function romanizeJapanese(lines: string[], waitMs = DICT_WAIT_MS): Promise<string[]> {
  const analyzer = await japaneseAnalyzer(waitMs);
  return Promise.all(lines.map(async (line) => (!/\p{L}/u.test(line) ? line : romanizeJapaneseTokens(await analyzer.parse(line)))));
}
