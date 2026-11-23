// Arabic-script romanization (arabic.ts): the pieces Google is asked for, the language it is
// asked from, and the letter-by-letter stand-in. Lines are made-up phrases, not lyrics.
import { describe, expect, it } from 'vitest';
import { arabicLetters, arabicPieces, arabicSource, forGoogle, romanizeArabic } from '../../src/background/text/arabic';
import { romanizeLinesDetailed } from '../../src/background/text/romanize';

describe('arabicPieces', () => {
  it('takes the Arabic-script words, without the Latin ones between them', () => {
    expect(arabicPieces('mama, شیر of يا حبيبي العربية')).toEqual(['شیر', 'يا حبيبي العربية']);
    expect(arabicPieces('just English')).toEqual([]);
  });
});

describe('arabicSource', () => {
  it("uses the song's language when it is written in Arabic script", () => {
    expect(arabicSource('fa', ['من'])).toBe('fa');
    expect(arabicSource('ur-PK', ['میں'])).toBe('ur');
    expect(arabicSource('ku', ['من'])).toBe('ckb');
  });
  it('reads the letters otherwise, Arabic by default', () => {
    expect(arabicSource('ta', ['میں تم سے'])).toBe('ur');
    expect(arabicSource(null, ['چه گفتی'])).toBe('fa');
    // A Persian ی in an Arabic phrase: still Arabic (Google guesses Kurdish when not told).
    expect(arabicSource(null, ['شیر', 'يا حبيبي'])).toBe('ar');
    expect(arabicSource(null, ['العربية'])).toBe('ar');
  });
});

describe('forGoogle', () => {
  it('writes the Persian ی and ک as Arabic letters when asking from Arabic', () => {
    expect(forGoogle(['شیر', 'کتاب'], 'ar')).toEqual(['شير', 'كتاب']);
    expect(forGoogle(['شیر'], 'fa')).toEqual(['شیر']);
  });
});

describe('arabicLetters', () => {
  it('writes ة as "a" (not "@") and the article as "al-"', () => {
    expect(arabicLetters('العربية')).toBe('al-arbiya');
    expect(arabicLetters('العربية')).not.toContain('@');
  });
  it('reads و and ي as glides or vowels, and keeps alif', () => {
    expect(arabicLetters('يا حبيبي')).toBe('ya hbibi');
    expect(arabicLetters('لا قيود')).toBe('la qyud');
    expect(arabicLetters('شیر')).toBe('shir');
  });
  it('uses the vowel marks when a line has them', () => {
    expect(arabicLetters('سَلَام')).toBe('salam');
  });
});

describe('romanizeArabic', () => {
  it("puts Google's romanization of each piece back between the line's other words", async () => {
    const asked: string[][] = [];
    const { result, complete } = await romanizeArabic(['yo يا حبيبي baby', 'يا حبيبي'], async (p) => {
      asked.push(p);
      return p.map(() => 'ya habibi');
    });
    expect(asked).toEqual([['يا حبيبي']]); // each piece once
    expect(result).toEqual(['yo ya habibi baby', 'ya habibi']);
    expect(complete).toBe(true);
  });
  it('falls back to the letters, not final, when Google cannot be asked', async () => {
    const { result, complete } = await romanizeArabic(['العربية'], async () => { throw new Error('offline'); });
    expect(result).toEqual(['al-arbiya']);
    expect(complete).toBe(false);
  });
  it('is not final when Google sent nothing for any piece', async () => {
    const { result, complete } = await romanizeArabic(['العربية'], async (p) => p.map(() => null));
    expect(result).toEqual(['al-arbiya']);
    expect(complete).toBe(false);
  });
  it('is used for Arabic runs in a Latin song', async () => {
    const out = await romanizeLinesDetailed(['so العربية of'], 'Latn', {
      google: async () => null,
      arabic: async (p) => p.map(() => 'alearabia'),
    });
    expect(out).toEqual({ lines: ['so alearabia of'], complete: true });
  });
});
