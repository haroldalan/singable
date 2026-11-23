// A "translation" that only spells the line out in the other language's letters.
//
// Asked to put a Tamil song into Hindi, the AI gave its refrain back letter for letter in
// Devanagari (a real song, 2026-11-23, seven tries of seven): the right script, so the server's
// check passes it, and no translation at all. Such a line reads the same aloud as the line it
// stands under, which the device can tell by its own romanizers: it is not taken, and Google's
// translation of that line shows in its place.
//
// Told only where both scripts are read on the device without loading anything (so not
// Japanese).
// A line that is rightly the same in both languages (a name, "la la la", a word two
// related languages share) is caught too, and loses nothing: Google's line says the same.
import { scriptCounts, type Script } from '../../shared/scripts';
import { romanizeNow } from './romanize';

/** The script most of a text's letters are in. */
function mainScript(text: string): Script | null {
  let best: Script | null = null;
  let n = 0;
  for (const [script, count] of scriptCounts(text)) if (count > n) { best = script; n = count; }
  return best;
}

/**
 * How a text sounds, roughly, as bare Latin consonants and vowels: doubled letters once, no
 * accents, an h after a consonant dropped (th/t, dh/d, kh/k are one sound to another
 * language's spelling). null where the device can't read the script.
 */
function sound(text: string, script: Script): string | null {
  const latin = romanizeNow(text, script);
  if (latin === null) return null;
  return latin.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '').replace(/([^aeiou])h/g, '$1').replace(/(.)\1+/g, '$1');
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/**
 * The same words spelled again: the consonants all but agree, and the whole all but so.
 * (Romanizers differ most on vowels: Tamil's "kannaana kannae" is Hindi's "kannaan kanne".)
 */
const CONSONANTS_ALIKE = 0.85;
const ALIKE = 0.7;

const alike = (a: string, b: string) => 1 - distance(a, b) / Math.max(a.length, b.length);

/** Whether `translation` is `line` spelled in another script: the same sounds, nothing translated. */
export function respelled(translation: string, line: string): boolean {
  const from = mainScript(line);
  const to = mainScript(translation);
  if (!from || !to || from === to) return false; // the same script: sameWords' business
  const a = sound(line, from);
  const b = sound(translation, to);
  if (!a || !b || Math.min(a.length, b.length) < 4) return false;
  const consonants = (x: string) => x.replace(/[aeiou]/g, '');
  const [ca, cb] = [consonants(a), consonants(b)];
  if (Math.min(ca.length, cb.length) < 3) return false;
  return alike(ca, cb) >= CONSONANTS_ALIKE && alike(a, b) >= ALIKE;
}
