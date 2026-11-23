// Korean, romanized as it is sung: the Revised Romanization of how a word is pronounced, not of
// its letters ("gachi" for 같이, "joahae" for 좋아해, "eomneun" for 없는). The sound changes are
// the standard pronunciation's, between the syllables of one word (a run of Hangul): a final
// consonant carried to a following vowel, ㅎ merging or dropping, ㄷ and ㅌ before 이, nasals and
// ㄹ meeting. Left out on purpose, as the Revised Romanization and fans' lyrics leave them out:
// tense consonants after a final ("eopseo", not "eopsseo"; "meokda", not "meoktta").
//
// An ㄴ that only some compound words add (꽃잎 "kkonnip") can't be told from spelling: a library
// that adds it by rule writes 필요 "pillyo", 연인 "yeonnin", 꿈인가 "kkumninga" (es-hangul 2.4, used
// until 2026-11-23). So it is added for the words in COMPOUNDS and nowhere else.

const ONSETS = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const VOWELS = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
/** Finals as the consonants they are written with: ㄳ is ㄱ then ㅅ. */
const FINALS = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const I = 20, YEO = 6;

const ONSET_LATIN: Record<string, string> = {
  ㄱ: 'g', ㄲ: 'kk', ㄴ: 'n', ㄷ: 'd', ㄸ: 'tt', ㄹ: 'r', ㅁ: 'm', ㅂ: 'b', ㅃ: 'pp', ㅅ: 's', ㅆ: 'ss', ㅇ: '', ㅈ: 'j', ㅉ: 'jj', ㅊ: 'ch', ㅋ: 'k', ㅌ: 't', ㅍ: 'p', ㅎ: 'h',
};
const FINAL_LATIN: Record<string, string> = { '': '', ㄱ: 'k', ㄴ: 'n', ㄷ: 't', ㄹ: 'l', ㅁ: 'm', ㅂ: 'p', ㅇ: 'ng' };
/** A final as it sounds with nothing carried away: one of ㄱ ㄴ ㄷ ㄹ ㅁ ㅂ ㅇ. */
const SOUNDS_AS: Record<string, string> = {
  ㄱ: 'ㄱ', ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㄱㅅ: 'ㄱ', ㄹㄱ: 'ㄱ',
  ㄴ: 'ㄴ', ㄴㅈ: 'ㄴ', ㄴㅎ: 'ㄴ',
  ㄷ: 'ㄷ', ㅅ: 'ㄷ', ㅆ: 'ㄷ', ㅈ: 'ㄷ', ㅊ: 'ㄷ', ㅌ: 'ㄷ', ㅎ: 'ㄷ',
  ㄹ: 'ㄹ', ㄹㅂ: 'ㄹ', ㄹㅅ: 'ㄹ', ㄹㅌ: 'ㄹ', ㄹㅎ: 'ㄹ',
  ㅁ: 'ㅁ', ㄹㅁ: 'ㅁ',
  ㅂ: 'ㅂ', ㅍ: 'ㅂ', ㅂㅅ: 'ㅂ', ㄹㅍ: 'ㅂ',
  ㅇ: 'ㅇ',
};
/** A consonant merged with a following ㅎ. */
const WITH_H: Record<string, string> = { ㄱ: 'ㅋ', ㄲ: 'ㅋ', ㅋ: 'ㅋ', ㄷ: 'ㅌ', ㅅ: 'ㅌ', ㅆ: 'ㅌ', ㅈ: 'ㅊ', ㅊ: 'ㅊ', ㅌ: 'ㅌ', ㅂ: 'ㅍ', ㅍ: 'ㅍ' };
const NASAL: Record<string, string> = { ㄱ: 'ㅇ', ㄷ: 'ㄴ', ㅂ: 'ㅁ' };
/** Letters on their own ("ㅋㅋㅋ", "ㅠㅠ"). */
const LETTER_LATIN: Record<string, string> = {
  ...ONSET_LATIN, ㅇ: 'ng',
  ㅏ: 'a', ㅐ: 'ae', ㅑ: 'ya', ㅒ: 'yae', ㅓ: 'eo', ㅔ: 'e', ㅕ: 'yeo', ㅖ: 'ye', ㅗ: 'o', ㅘ: 'wa', ㅙ: 'wae', ㅚ: 'oe', ㅛ: 'yo', ㅜ: 'u', ㅝ: 'wo', ㅞ: 'we', ㅟ: 'wi', ㅠ: 'yu', ㅡ: 'eu', ㅢ: 'ui', ㅣ: 'i',
};

/**
 * Compound words, common in lyrics, whose parts meet differently from a word and its ending:
 * written here as they sound (an ㄴ added, or the first part's final as it sounds on its own),
 * and then romanized by the rules like any other word.
 */
const COMPOUNDS: [RegExp, string][] = ([
  ['꽃잎', '꼰닙'], ['나뭇잎', '나문닙'], ['깻잎', '깬닙'], ['한여름', '한녀름'], ['첫여름', '천녀름'], ['늦여름', '는녀름'],
  ['별일', '별릴'], ['웬일', '웬닐'], ['옛일', '옌닐'], ['앞일', '암닐'], ['뒷일', '뒨닐'], ['솜이불', '솜니불'], ['담요', '담뇨'],
  ['맛없', '마덦'], ['멋없', '머덦'], ['첫인상', '처딘상'],
] as [string, string][]).map(([written, sounds]) => [new RegExp(written, 'g'), sounds]);

interface Syllable { onset: string; vowel: number; final: string }

function syllable(ch: string): Syllable {
  const n = ch.charCodeAt(0) - 0xac00;
  return { onset: ONSETS[Math.floor(n / 588)]!, vowel: Math.floor(n / 28) % 21, final: FINALS[n % 28]! };
}

/**
 * Whether a syllable is the ending 이 or 히, or their 여 and 혀 (붙여, 닫혀, 붙였), before which
 * ㄷ and ㅌ become j and ch. 여 and 혀 with another final are a word of their own (맏형 "matyeong").
 */
const softens = (b: Syllable) => b.vowel === I || (b.vowel === YEO && (b.final === '' || b.final === 'ㅆ'));

/** The sound changes where syllable `a` meets the next one, `b`: both are changed in place. */
function meet(a: Syllable, b: Syllable): void {
  const f = a.final;
  if (!f) return;
  const last = f.at(-1)!;
  const rest = f.slice(0, -1);

  // A following vowel takes the final consonant: 있어 "isseo", 읽어 "ilgeo", 없어 "eopseo".
  if (b.onset === 'ㅇ') {
    if (f === 'ㅇ') return;
    // ㅎ is silent before a vowel, and what stood before it is carried instead: 좋아 "joa", 많이 "mani".
    let carried = last === 'ㅎ' ? rest : last;
    // ㄷ and ㅌ before 이 (and its 여): 같이 "gachi", 굳이 "guji", 붙여 "buchyeo".
    if (softens(b) && (carried === 'ㄷ' || carried === 'ㅌ')) carried = carried === 'ㄷ' ? 'ㅈ' : 'ㅊ';
    a.final = last === 'ㅎ' ? '' : rest;
    if (carried) b.onset = carried;
    return;
  }

  // A final and a following ㅎ merge: 못해 "motae", 축하 "chuka", 밝히 "balki", 닫혀 "dachyeo".
  if (b.onset === 'ㅎ') {
    const sounded = rest && (last === 'ㅅ' || last === 'ㅎ') ? SOUNDS_AS[f]! : last; // ㄳ ㅄ ㄽ: the ㅅ is silent here
    const merged = WITH_H[sounded];
    if (merged) {
      b.onset = (sounded === 'ㄷ' || sounded === 'ㅌ') && softens(b) ? 'ㅊ' : merged;
      a.final = sounded === last ? rest : '';
      return;
    }
  }

  // A final ㅎ and a following consonant: 좋다 "jota", 많고 "manko", 싫지 "silchi", 좋네 "jonne".
  if (last === 'ㅎ') {
    if (b.onset === 'ㄱ' || b.onset === 'ㄷ' || b.onset === 'ㅈ') {
      b.onset = WITH_H[b.onset]!;
      a.final = rest;
      if (!rest) return;
    } else if (b.onset === 'ㅅ') {
      a.final = rest;
      if (!rest) return;
    } else if (b.onset === 'ㄴ' && !rest) {
      a.final = 'ㄴ';
      return;
    }
  }

  // What is left sounds as one of seven finals. ㄺ before ㄱ is ㄹ (읽고 "ilgo"); 밟 is "bap".
  let sound = SOUNDS_AS[a.final] ?? '';
  if (a.final === 'ㄹㄱ' && b.onset === 'ㄱ') sound = 'ㄹ';
  if (a.final === 'ㄹㅂ' && a.onset === 'ㅂ' && a.vowel === 0) sound = 'ㅂ';

  // Before ㄴ and ㅁ: 먹는 "meongneun", 있는 "inneun", 없는 "eomneun".
  if ((b.onset === 'ㄴ' || b.onset === 'ㅁ') && NASAL[sound]) sound = NASAL[sound]!;
  // Before ㄹ: 독립 "dongnip", 심리 "simni", 신라 "silla". After ㄹ, ㄴ: 설날 "seollal".
  if (b.onset === 'ㄹ') {
    if (NASAL[sound]) { sound = NASAL[sound]!; b.onset = 'ㄴ'; }
    else if (sound === 'ㅁ' || sound === 'ㅇ') b.onset = 'ㄴ';
    else if (sound === 'ㄴ') sound = 'ㄹ';
  } else if (sound === 'ㄹ' && b.onset === 'ㄴ') b.onset = 'ㄹ';
  a.final = sound;
}

function word(run: string): string {
  let spelled = run;
  for (const [written, sounds] of COMPOUNDS) spelled = spelled.replace(written, sounds);
  const s = [...spelled].map(syllable);
  for (let i = 0; i < s.length - 1; i++) meet(s[i]!, s[i + 1]!);
  const end = s.at(-1)!;
  end.final = end.final === 'ㄹㅂ' && end.onset === 'ㅂ' && end.vowel === 0 ? 'ㅂ' : SOUNDS_AS[end.final] ?? '';
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const { onset, vowel, final } = s[i]!;
    // ㄹ after a final ㄹ is the second "l" of "ll"; elsewhere an onset ㄹ is "r".
    out += (onset === 'ㄹ' && s[i - 1]?.final === 'ㄹ' ? 'l' : ONSET_LATIN[onset]!) + VOWELS[vowel]! + FINAL_LATIN[final]!;
  }
  return out;
}

/** A line with its Hangul romanized; everything else (English, digits, punctuation) as written. */
export function romanizeKorean(line: string): string {
  return line
    .replace(/[가-힣]+/g, word)
    .replace(/[ㄱ-ㅣ]/g, (letter) => LETTER_LATIN[letter] ?? letter);
}
