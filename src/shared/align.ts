// Puts back AI translations that landed on the neighbouring line. Where a sentence runs across
// two lines, the AI sometimes returns the two translations swapped (Korean and Japanese put the
// clauses in the other order: found live 2026-11-11, and no prompt wording stopped it every
// time). Google translates line by line and never swaps them, so its version, worse as it reads,
// says which line each AI translation belongs to: when each of two neighbouring AI lines shares
// clearly more words with Google's translation of the other line, the two are swapped back.

const FILLER = new Set(
  'a an the and or but of to in on at for from by with as is are was were be been am i me my you your it its this that so just like oh'.split(' '),
);

function words(s: string): Set<string> {
  const out = new Set<string>();
  for (const w of s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []) {
    const t = w.replace(/^'+|'+$/g, '').replace(/'s$/, '');
    if (t.length > 1 && !FILLER.has(t)) out.add(t.length > 5 ? t.slice(0, 5) : t);
  }
  return out;
}

/** Shared words over all words (0 when either has none). */
export function overlap(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return 0;
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

/** How much more each AI line must look like the other line's Google translation than its own. */
const MARGIN = 0.25;
/** And how much it must look like it at all. */
const FLOOR = 0.25;

/**
 * The AI's translations with neighbouring swapped pairs put back, judged against Google's.
 * Lines that are the same text (a repeated line) are never swapped. Returns the input when
 * nothing moves.
 */
export function unswap(
  ai: (string | null)[],
  google: (string | null)[] | null | undefined,
  lines?: string[],
): (string | null)[] {
  if (!google || google.length !== ai.length) return ai;
  let out = ai;
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i];
    const b = out[i + 1];
    if (!a || !b || a === b || (lines && lines[i] === lines[i + 1])) continue;
    const straight = [overlap(a, google[i]), overlap(b, google[i + 1])];
    const crossed = [overlap(a, google[i + 1]), overlap(b, google[i])];
    if (crossed[0]! >= FLOOR && crossed[1]! >= FLOOR && crossed[0]! >= straight[0]! + MARGIN && crossed[1]! >= straight[1]! + MARGIN) {
      if (out === ai) out = [...ai];
      out[i] = b;
      out[i + 1] = a;
      i++; // a pair is settled; the next pair starts after it
    }
  }
  return out;
}
