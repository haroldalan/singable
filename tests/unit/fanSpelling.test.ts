// Romanization spelled the way fans write it, so non-speakers sing it right (user test
// 2026-11-27): Indic long vowels, Tamil e/o and dh, traditional Chinese readings, Cantonese,
// Arabic ع, and restored songs' English words. Single words and made-up phrases, not lyrics.
import { describe, expect, it } from 'vitest';
import { deleteSchwas, romanizeIndic } from '../../src/background/text/indic';
import { romanizeTamil } from '../../src/background/text/tamil';
import { isCantonese, romanizeChinese, romanizeMandarin, spaceJyutping, toSimplified } from '../../src/background/text/chinese';
import { fanSpelling, romanizeArabic } from '../../src/background/text/arabic';
import { LineStore, withSpotifysEnglish } from '../../src/content/lineStore';
import { DEFAULT_SETTINGS } from '../../src/shared/types';

describe('Indic long vowels', () => {
  it('doubles long vowels everywhere in Telugu, Kannada and Malayalam', () => {
    expect(romanizeIndic('నాటు', 'Telu')).toBe('naatu');
    expect(romanizeIndic('నీ', 'Telu')).toBe('nee');
    expect(romanizeIndic('ఆ', 'Telu')).toBe('aa');
    expect(romanizeIndic('చూపు', 'Telu')).toBe('choopu');
    expect(romanizeIndic('అంటావా', 'Telu')).toBe('antaavaa');
    expect(romanizeIndic('ನಾನು', 'Knda')).toBe('naanu');
    expect(romanizeIndic('നീ', 'Mlym')).toBe('nee');
  });
  it('keeps the long e and o single ("ee" and "oo" would read as i and u)', () => {
    expect(romanizeIndic('ప్రేమ', 'Telu')).toBe('prema');
    expect(romanizeIndic('కోపం', 'Telu')).toBe('kopam');
  });
  it('writes a lone long vowel doubled in Hindi and Punjabi, other final ones single', () => {
    expect(romanizeIndic('आ', 'Deva')).toBe('aa');
    expect(romanizeIndic('ਆ', 'Guru')).toBe('aa');
    expect(romanizeIndic('मेरा', 'Deva')).toBe('mera');
    expect(romanizeIndic('तू', 'Deva')).toBe('tu');
    expect(romanizeIndic('की', 'Deva')).toBe('ki');
  });
  it('writes two vowels side by side as fans do', () => {
    expect(romanizeIndic('जाऊँ', 'Deva')).toBe('jaaun');
    expect(romanizeIndic('आऊँगा', 'Deva')).toBe('aaunga');
    expect(romanizeIndic('दिए', 'Deva')).toBe('diye');
    expect(romanizeIndic('लिए', 'Deva')).toBe('liye');
    expect(romanizeIndic('गए', 'Deva')).toBe('gaye');
    expect(romanizeIndic('आए', 'Deva')).toBe('aaye');
    expect(romanizeIndic('आईना', 'Deva')).toBe('aaina');
    expect(romanizeIndic('हुए', 'Deva')).toBe('hue');
    expect(romanizeIndic('आओ', 'Deva')).toBe('aao');
    expect(romanizeIndic('ਜਾਵੀਏਂ', 'Guru')).toBe('jaaviyen');
    // The diphthongs stay as they are.
    expect(romanizeIndic('कैसे', 'Deva')).toBe('kaise');
    expect(romanizeIndic('मैं', 'Deva')).toBe('main');
  });
});

describe('Hindi schwa before -iyā', () => {
  it('keeps the a sung before the -iyā ending', () => {
    expect(romanizeIndic('केसरिया', 'Deva')).toBe('kesariya');
    expect(romanizeIndic('नगरिया', 'Deva')).toBe('nagariya');
    expect(deleteSchwas('केसरिया', 'Deva')).toBe('केसरिया');
  });
  it('still drops it in plurals and elsewhere', () => {
    expect(romanizeIndic('लड़कियाँ', 'Deva')).toBe('ladkiyaan');
    expect(romanizeIndic('तितलियाँ', 'Deva')).toBe('titliyaan');
    expect(romanizeIndic('धड़कन', 'Deva')).toBe('dhadkan');
    expect(romanizeIndic('समझना', 'Deva')).toBe('samajhna');
  });
});

describe('Gurmukhi addak and Malayalam', () => {
  it('doubles after the addak, but not a letter written with an h', () => {
    expect(romanizeIndic('ਵਿੱਚ', 'Guru')).toBe('vich');
    expect(romanizeIndic('ਸੱਚ', 'Guru')).toBe('sach');
    expect(romanizeIndic('ਜੱਟ', 'Guru')).toBe('jatt');
    expect(romanizeIndic('ਗੱਲ', 'Guru')).toBe('gall');
  });
  it('writes ന്റ "nt", റ്റ "tt", and a final ് as u', () => {
    expect(romanizeIndic('എന്റെ', 'Mlym')).toBe('ente');
    expect(romanizeIndic('കാറ്റ്', 'Mlym')).toBe('kaattu');
    expect(romanizeIndic('അവൾ', 'Mlym')).toBe('aval');
  });
});

describe('Tamil', () => {
  it('keeps the g of a word-final ng (English words written in Tamil)', () => {
    expect(romanizeTamil('வாத்தி கம்மிங்')).toBe('vaatthi kamming');
    expect(romanizeTamil('டார்லிங்')).toBe('taarling');
    expect(romanizeTamil('ஃபீலிங்')).toBe('feeling');
    expect(romanizeTamil('டார்லிங்,')).toBe('taarling,');
    // Before க the g is in the next letter.
    expect(romanizeTamil('எங்க')).toBe('enga');
  });
  it('writes the long e and o "e" and "o"', () => {
    expect(romanizeTamil('எங்கேயோ')).toBe('engeyo');
    expect(romanizeTamil('தேடி')).toBe('thedi');
    expect(romanizeTamil('அய்யோ')).toBe('ayyo');
    expect(romanizeTamil('ரங்கோலி')).toBe('rangoli');
    expect(romanizeTamil('ஓ')).toBe('o');
  });
  it('writes த between vowels "dh", as after a nasal', () => {
    expect(romanizeTamil('காதல்')).toBe('kaadhal');
    expect(romanizeTamil('அது')).toBe('adhu');
    expect(romanizeTamil('இந்த')).toBe('indha');
    expect(romanizeTamil('தமிழ்')).toBe('thamizh');
  });
  it('keeps the long vowels doubled, listed words as listed, English as written', () => {
    expect(romanizeTamil('நான் நீ')).toBe('naan nee');
    expect(romanizeTamil('ஹீரோ')).toBe('hero');
    expect(romanizeTamil('போன்')).toBe('phone');
    expect(romanizeTamil('என் baby')).toBe('en baby');
  });
});

describe('Mandarin readings pinyin-pro gets wrong in common lyrics', () => {
  it('reads 不着 as zháo, 得 before a complement as de, and 舍不得 as shě', () => {
    expect(romanizeMandarin('我睡不着')).toBe('wǒ shuì bù zháo');
    expect(romanizeMandarin('找不着你')).toBe('zhǎo bù zháo nǐ');
    expect(romanizeMandarin('睡不著')).toBe('shuì bù zháo');
    expect(romanizeMandarin('看得见')).toBe('kàn de jiàn');
    expect(romanizeMandarin('听得到')).toBe('tīng de dào');
    expect(romanizeMandarin('跑得快')).toBe('pǎo de kuài');
    expect(romanizeMandarin('爱得深')).toBe('ài de shēn');
    expect(romanizeMandarin('笑得很甜')).toBe('xiào de hěn tián');
    expect(romanizeMandarin('舍不得')).toBe('shě bù de');
    expect(romanizeMandarin('恨不得')).toBe('hèn bù de');
  });
  it('leaves the words where they are read right as they were', () => {
    expect(romanizeMandarin('不着边际')).toBe('bù zhuó biān jì');
    expect(romanizeMandarin('看着你')).toBe('kàn zhe nǐ');
    expect(romanizeMandarin('着急')).toBe('zháo jí');
    expect(romanizeMandarin('我得到了')).toBe('wǒ dé dào le');
    expect(romanizeMandarin('值得')).toBe('zhí dé');
    expect(romanizeMandarin('获得')).toBe('huò dé');
    expect(romanizeMandarin('不得不')).toBe('bù dé bù');
    expect(romanizeMandarin('记得')).toBe('jì de');
    expect(romanizeMandarin('I love 你 baby')).toBe('I love nǐ baby');
    expect(romanizeMandarin('你好！世界')).toBe('nǐ hǎo ！ shì jiè');
  });
});

describe('Mandarin from traditional characters', () => {
  it('reads them as their simplified forms', () => {
    expect(romanizeMandarin('怎麼')).toBe('zěn me');
    expect(romanizeMandarin('因為')).toBe('yīn wèi');
    expect(romanizeMandarin('還是')).toBe('hái shì');
    expect(romanizeMandarin('好嗎')).toBe('hǎo ma');
  });
  it('reads 著 as the particle zhe, but zhù in its own words', () => {
    expect(romanizeMandarin('看著')).toBe('kàn zhe');
    expect(romanizeMandarin('著名')).toBe('zhù míng');
    expect(romanizeMandarin('原著')).toBe('yuán zhù');
    expect(toSimplified('乾杯')).toBe('干杯');
  });
  it('keeps simplified lines and English words as they were', () => {
    expect(romanizeMandarin('我爱你')).toBe('wǒ ài nǐ');
    expect(romanizeMandarin('我愛你 baby')).toBe('wǒ ài nǐ baby');
  });
});

describe('Cantonese', () => {
  it("is told by the song's language, or by characters only Cantonese writes", () => {
    expect(isCantonese(['你好'], 'yue')).toBe(true);
    expect(isCantonese(['你好'], 'zh-HK')).toBe(true);
    expect(isCantonese(['你好'], 'zh-Hant-HK')).toBe(true);
    expect(isCantonese(['你好'], 'zh')).toBe(false);
    expect(isCantonese(['你好'], null)).toBe(false);
    expect(isCantonese(['佢哋唔知', '我食咗飯'], null)).toBe(true);
    expect(isCantonese(['佢哋唔知', '我食咗飯'], 'zh')).toBe(true);
    // A Mandarin tag is taken at its word, and one stray character isn't enough.
    expect(isCantonese(['佢哋唔知'], 'cmn')).toBe(false);
    expect(isCantonese(['唔', '我爱你永远不变在这个世界上只有你明天会更好'], null)).toBe(false);
  });
  it("gets Google's Jyutping, a space between syllables, and never pinyin", async () => {
    expect(spaceJyutping('ngo5dei6 heoi3')).toBe('ngo5 dei6 heoi3');
    const asked: string[][] = [];
    const ok = await romanizeChinese(['你好', '我哋'], { language: 'yue', cantonese: async (l) => { asked.push(l); return ['nei5hou2', null]; } });
    expect(asked).toEqual([['你好', '我哋']]);
    expect(ok).toEqual({ result: ['nei5 hou2', null], complete: true });
    expect(await romanizeChinese(['你好'], { language: 'yue' })).toEqual({ result: [null], complete: false });
    expect(await romanizeChinese(['你好'], { language: 'yue', cantonese: async () => { throw new Error('offline'); } })).toEqual({ result: [null], complete: false });
  });
  it('leaves a Mandarin song in pinyin, without asking', async () => {
    const out = await romanizeChinese(['你好'], { language: 'zh', cantonese: async () => { throw new Error('not asked'); } });
    expect(out).toEqual({ result: ['nǐ hǎo'], complete: true });
  });
});

describe("Arabic: Google's romanization as fans spell it", () => {
  it('writes ع as nothing at the start of a word and an apostrophe elsewhere', () => {
    expect(fanSpelling('معاك', 'maeak')).toBe("ma'ak");
    expect(fanSpelling('على', 'ealaa')).toBe('alaa');
    expect(fanSpelling('بعد', 'baed')).toBe("ba'd");
    expect(fanSpelling('يا عمري', 'ya eumri')).toBe('ya umri');
    expect(fanSpelling('معاك،', 'maeak,')).toBe("ma'ak,");
  });
  it('leaves an e alone where it is not the ع (Persian, Urdu)', () => {
    expect(fanSpelling('میرے', 'mere')).toBe('mere');
    expect(fanSpelling('که', 'ke')).toBe('ke');
  });
  it("drops a hamza's apostrophe at the start of a word", () => {
    expect(fanSpelling('أنا', "'ana")).toBe('ana');
    expect(fanSpelling('سماء', "sama'")).toBe("sama'");
  });
  it('gives the few spoken words Google reads as other words their sung vowels', () => {
    expect(fanSpelling('تملي', 'tumli')).toBe('tamalli');
    expect(fanSpelling('ليه كده', 'lyh kadah')).toBe('leih keda');
    // Words that don't line up are left as Google wrote them.
    expect(fanSpelling('تملي معاك', 'tumlimaeak')).toBe('tumlimaeak');
  });
  it('is applied to what Google sends, not to the stand-in', async () => {
    const { result } = await romanizeArabic(['oh معاك'], async (p) => p.map(() => 'maeak'));
    expect(result).toEqual(["oh ma'ak"]);
    const offline = await romanizeArabic(['العربية'], async () => null);
    expect(offline.result).toEqual(['al-arbiya']);
  });
});

describe("restored songs: English words from Spotify's line", () => {
  it('takes the English word where ours is a sound-spelling of it', () => {
    expect(withSpotifysEnglish('oy dhis kolam', 'Why this kolam')).toBe('Why this kolam');
    expect(withSpotifysEnglish('en bebi tripi', 'En baby trippy')).toBe('en baby trippy');
    expect(withSpotifysEnglish('lav storiyaan', 'love stories')).toBe('love stories');
    expect(withSpotifysEnglish('paays singin', 'boys singing')).toBe('boys singing');
    expect(withSpotifysEnglish('oyttu kolam', 'White kolam')).toBe('White kolam');
  });
  it("never takes Spotify's spelling of the song's own words", () => {
    expect(withSpotifysEnglish('naatu naatu', 'Natu natu')).toBe('naatu naatu');
    expect(withSpotifysEnglish('uske baad', 'uske bad')).toBe('uske baad');
    expect(withSpotifysEnglish('aaj ki raat', 'Aaj ki night')).toBe('aaj ki raat');
    expect(withSpotifysEnglish('dil mein', 'Dil me')).toBe('dil mein');
    expect(withSpotifysEnglish('oh oh aa', 'oh oh oh')).toBe('oh oh aa');
  });
  it('lines words up in order, a word missing on either side', () => {
    expect(withSpotifysEnglish('en bebi vaa', 'baby vaa')).toBe('en baby vaa');
    expect(withSpotifysEnglish('bebi', 'oh my baby')).toBe('baby');
    expect(withSpotifysEnglish('en bebi, vaa!', 'en baby vaa')).toBe('en baby, vaa!');
  });
  it("is used for restored songs' lines, and only for those", async () => {
    const store = new LineStore(async (req) => ({ script: 'Deva', romanized: req.lines.map(() => 'meri bebi'), translated: null }), { ...DEFAULT_SETTINGS, mode: 'romanized' });
    const restored = store.addRestored(['Meri baby'], ['मेरी बेबी'], 'hi');
    const plain = store.addSong(['मेरी बेबी जान'], 'hi');
    await new Promise((r) => setTimeout(r, 0));
    expect(store.resolve(restored, 'Meri baby')?.info.romanized).toBe('meri baby');
    expect(store.resolve(restored, 'मेरी बेबी')?.info.romanized).toBe('meri baby');
    expect(store.resolve(plain, 'मेरी बेबी जान')?.info.romanized).toBe('meri bebi');
  });
});
