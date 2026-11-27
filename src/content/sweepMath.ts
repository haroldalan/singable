// How long a line without word times takes to sing, for the word sweep (sweep.ts).

/** Syllables, roughly: what the time of a line without word timings is shared out by. */
export function syllables(text: string): number {
  let n = 0;
  for (const m of text.matchAll(/\p{Script=Latin}+|\p{Script=Cyrillic}+|\p{Script=Greek}+/gu)) {
    const w = m[0].toLowerCase();
    let v = w.match(/[aeiouyäöüàáâãèéêìíîòóôõùúûāēīōūəàèìòùаеёиоуыэюяαεηιουω]+/gu)?.length ?? 1;
    // A silent final e ("rise", "love"), not "-le" ("little") nor a word that is all vowel.
    if (v > 1 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) v--;
    n += Math.max(1, v);
  }
  // Every other letter or mark-less character (Hangul blocks, kana, Han, Indic aksharas, Thai...)
  // counts as about a syllable; combining marks don't.
  n += [...text.replace(/\p{Script=Latin}+|\p{Script=Cyrillic}+|\p{Script=Greek}+/gu, '')].filter((c) => /\p{L}/u.test(c)).length;
  return Math.max(1, n);
}

/** How long a line takes to sing when only its start and the next line's are known. */
export function sungFor(text: string, gapMs: number): number {
  // About 4 syllables a second, and never past the next line (less a breath): a short line
  // before an instrumental break isn't spread over the break.
  const est = syllables(text) * 250 + 300;
  return Math.min(est, Math.max(0, gapMs - 150));
}
