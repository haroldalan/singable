// Lyric lines rarely end in a full stop; translations often add one ("I miss you."), which reads
// like a notice on a screen of sung lines (found in a user test, 2026-11-27). A translation keeps
// a final full stop only when its line has one. Applied as lines are shown, so translations
// cached before this, and Google's and the AI's alike, all follow it.

/** The line ends a sentence with punctuation of its own (a full stop, a question, an ellipsis). */
const OWN_END = /[.。．!?！？…।۔؟][\s"'”’」』)\]]*$/u;
/** A single full stop added at the end (not an ellipsis). */
const ADDED_STOP = /(?<![.…])[.。．।۔]\s*$/u;

/** `translation` without a full stop at its end that `line` doesn't have. */
export function matchLineEnd(line: string, translation: string): string {
  if (OWN_END.test(line)) return translation;
  return translation.replace(ADDED_STOP, '');
}
