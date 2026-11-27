// Romanization, routed by script run: a line is cut only where one non-Latin script meets
// another (a Devanagari phrase in a Tamil line), each run goes to its script's engine, and
// Latin words (English, mostly) stay inside their run, as written. Local engines first (instant, offline);
// Google's romanization for scripts without a good local engine (Arabic-script languages,
// asked for by their pieces from a named language (arabic.ts); Hebrew, ...), and for Japanese
// lines the dictionary can't read. Generic transliteration
// is the last resort.
import { romanizeChinese, romanizeMandarin, type ChineseDeps } from './chinese';
import { arabicLetters, romanizeArabic } from './arabic';
import { romanizeCyrillic } from './cyrillic';
import { romanizeTamil } from './tamil';
import { transliterate } from 'transliteration';
import { charScript, lineHas, type Script } from '../../shared/scripts';
import { romanizeIndic, supportsIndic } from './indic';
import { romanizeJapanese } from './japanese';
import { romanizeKorean } from './korean';
import { romanizeThaiLine } from './thai';

/**
 * Scripts Google romanizes better than any local engine we have, from the song's shared request.
 * Arabic script too, but from a request of its own (deps.arabic): see arabic.ts.
 */
export const GOOGLE_PREFERRED = new Set<Script>(['Hebr', 'Laoo', 'Khmr', 'Mymr', 'Sinh', 'Ethi']);

function stripMarks(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036F]/g, '').normalize('NFC');
}

/** A kanji left in a Japanese romanization: the dictionary had no reading for it. */
const UNREAD_KANJI = /\p{Script=Han}/u;

export interface RomanizeDeps extends ChineseDeps {
  /** Google romanization for lines; null when unavailable. */
  google: (lines: string[]) => Promise<(string | null)[] | null>;
  /** Google romanization of Arabic-script pieces, from their language (arabic.ts). */
  arabic?: (pieces: string[]) => Promise<(string | null)[] | null>;
}

/** The stand-in when nothing better answered: letter by letter. */
const stopgap = (script: Script) => (l: string) => (script === 'Arab' ? arabicLetters(l) : transliterate(l));

/** Japanese: local by word; Google for lines with an unread kanji, or all lines without the dictionary. */
async function japanese(lines: string[], deps: RomanizeDeps): Promise<(string | null)[] | null> {
  let local: string[];
  try {
    local = await romanizeJapanese(lines);
  } catch {
    return deps.google(lines).catch(() => null);
  }
  const unread = local.flatMap((r, i) => (UNREAD_KANJI.test(r) ? [i] : []));
  if (!unread.length) return local;
  const google = await deps.google(unread.map((i) => lines[i])).catch(() => null);
  if (google) unread.forEach((i, k) => { if (google[k]) local[i] = google[k]!; });
  return local;
}

/**
 * A line in Latin letters, at once: by the engines that need nothing loaded or fetched (so
 * not Japanese). null where there is none for the script.
 */
export function romanizeNow(line: string, script: Script): string | null {
  switch (script) {
    case 'Latn':
      return line;
    case 'Jpan':
      return null;
    default:
      return syncLines([line], script)?.[0] ?? null;
  }
}

/** Local romanization for one script; null when no local engine handles it. */
async function localLines(lines: string[], script: Script, deps: RomanizeDeps): Promise<(string | null)[] | null> {
  return script === 'Jpan' ? japanese(lines, deps) : syncLines(lines, script);
}

function syncLines(lines: string[], script: Script): string[] | null {
  switch (script) {
    case 'Hani':
      return lines.map(romanizeMandarin);
    case 'Kore':
      return lines.map(romanizeKorean);
    case 'Cyrl':
      return romanizeCyrillic(lines);
    case 'Taml':
      return lines.map(romanizeTamil);
    case 'Thai':
      return lines.map((l) => romanizeThaiLine(l));
    case 'Grek': case 'Geor': case 'Armn':
      return lines.map((l) => transliterate(l));
    default:
      if (supportsIndic(script)) return lines.map((l) => romanizeIndic(l, script));
      return null;
  }
}

/**
 * The script a line is romanized as: the song's script when the line has it, otherwise
 * the line's own main non-Latin script (a Japanese line in a K-pop song). null: nothing
 * to romanize (English lines, numbers).
 */
export function lineScript(line: string, songScript: Script): Script | null {
  // A Japanese line in a Chinese song: read as Japanese, not as pinyin.
  if (songScript === 'Hani' && /[\u3041-\u3096\u30A1-\u30FA]/.test(line)) return 'Jpan';
  if (songScript !== 'Latn' && songScript !== 'Other' && lineHas(line, songScript)) return songScript;
  const counts = new Map<Script, number>();
  let kana = false;
  for (const ch of line) {
    const s = charScript(ch);
    if (!s || s === 'Latn') continue;
    if (s === 'Jpan') kana = true;
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  if (kana && counts.has('Hani')) {
    counts.set('Jpan', (counts.get('Jpan') ?? 0) + counts.get('Hani')!);
    counts.delete('Hani');
  }
  let best: Script | null = null;
  let n = 0;
  for (const [s, c] of counts) if (c > n) { best = s; n = c; }
  return best;
}

/**
 * complete: false when the result is a stopgap worth replacing later (generic
 * transliteration, Google unreachable for a script that needs it, kanji left unread).
 */
async function romanizeGroup(lines: string[], script: Script, deps: RomanizeDeps): Promise<{ result: (string | null)[]; complete: boolean }> {
  if (script === 'Hani') return romanizeChinese(lines, deps);
  if (script === 'Arab' && deps.arabic) return romanizeArabic(lines, deps.arabic);
  let result: (string | null)[] | null = null;
  if (GOOGLE_PREFERRED.has(script)) {
    result = await deps.google(lines).catch(() => null);
    // Google answered but has no romanization for this language: generic transliteration is
    // the answer, and it is final (asking again gets the same nothing).
    if (result && !result.some(Boolean)) return { result: lines.map(stopgap(script)), complete: true };
    if (result) result = result.map((r) => (r ? stripMarks(r) : r));
  }
  if (!result) {
    try {
      result = await localLines(lines, script, deps);
    } catch {
      result = null;
    }
  }
  if (!result) result = await deps.google(lines).catch(() => null);
  if (!result) return { result: lines.map(stopgap(script)), complete: false };
  // Japanese with a kanji still unread means Google couldn't be asked: worth another try.
  const complete = !(script === 'Jpan' && result.some((r) => r && UNREAD_KANJI.test(r)));
  return { result, complete };
}

/** Romanizes a song's lines. Lines with nothing to romanize stay null. */
export async function romanizeLines(lines: string[], songScript: Script, deps: RomanizeDeps): Promise<(string | null)[]> {
  return (await romanizeLinesDetailed(lines, songScript, deps)).lines;
}

/** A stretch of a line in one non-Latin script (Latin words, digits and punctuation inside it). */
export interface Run {
  text: string;
  /** The script it is romanized as; null for a line with no non-Latin letters. */
  script: Script | null;
}

/**
 * A line cut where one non-Latin script meets another: Latin, digits, spaces and punctuation
 * belong to the run they sit in (the gap between two runs goes with the first). A line in one
 * script is one run, the whole line. Kanji is Japanese in a Japanese line (kana, or a Japanese
 * song), Chinese otherwise.
 */
export function scriptRuns(line: string, songScript: Script): Run[] {
  const japanese = songScript === 'Jpan' || /[\u3041-\u3096\u30A1-\u30FA]/.test(line);
  const runs: Run[] = [];
  let cur: Run | null = null;
  let pending = '';
  for (const ch of line) {
    let s = charScript(ch);
    if (s === 'Hani' && japanese) s = 'Jpan';
    if (!s || s === 'Latn' || s === 'Other') {
      if (cur) cur.text += ch;
      else pending += ch;
      continue;
    }
    if (!cur || cur.script !== s) {
      // A new script: the text since the last letter of the previous run stays with it.
      cur = { text: pending + ch, script: s };
      pending = '';
      runs.push(cur);
    } else cur.text += ch;
  }
  if (!runs.length) return [{ text: line, script: null }];
  if (pending) runs[0].text = pending + runs[0].text;
  return runs;
}

/** An engine's output with the run's Latin words put back as written (some engines lowercase them). */
export function keepLatin(input: string, output: string): string {
  let out = output;
  let from = 0;
  const letter = /[\p{L}\p{M}]/u;
  for (const m of input.matchAll(/\p{Script=Latin}[\p{Script=Latin}\p{M}'’-]*/gu)) {
    const w = m[0];
    // The word on its own, never inside a romanized one: an English "I" in the line must not
    // capitalise the i of "shisen" (2026-11-27).
    const lower = out.toLowerCase();
    const want = w.toLowerCase();
    let at = lower.indexOf(want, from);
    while (at >= 0 && (letter.test(out[at - 1] ?? '') || letter.test(out[at + w.length] ?? ''))) at = lower.indexOf(want, at + 1);
    if (at < 0) continue;
    out = out.slice(0, at) + w + out.slice(at + w.length);
    from = at + w.length;
  }
  return out;
}

/** romanizeLines, also saying whether the result is final (see romanizeGroup). */
export async function romanizeLinesDetailed(lines: string[], songScript: Script, deps: RomanizeDeps): Promise<{ lines: (string | null)[]; complete: boolean }> {
  let complete = true;
  const runs = lines.map((l) => scriptRuns(l, songScript));
  const done = runs.map((rs) => rs.map((r) => r.text));
  // Every run of one script in the song goes to its engine together (one Google request per
  // song, not per run).
  const groups = new Map<Script, [number, number][]>();
  runs.forEach((rs, i) => rs.forEach((r, k) => {
    if (r.script) groups.set(r.script, [...(groups.get(r.script) ?? []), [i, k]]);
  }));
  await Promise.all(
    [...groups].map(async ([script, at]) => {
      const texts = at.map(([i, k]) => runs[i][k].text.trim());
      const { result, complete: groupComplete } = await romanizeGroup(texts, script, deps);
      if (!groupComplete) complete = false;
      at.forEach(([i, k], q) => {
        const r = result[q]?.trim();
        if (!r) return;
        // The run's own spacing around it, its Latin words as written.
        const text = runs[i][k].text;
        const lead = text.match(/^\s*/)![0];
        const trail = text.match(/\s*$/)![0];
        done[i][k] = lead + keepLatin(text, r) + trail;
      });
    }),
  );
  const out = lines.map((l, i) => {
    if (!runs[i].some((r) => r.script)) return null;
    const r = done[i].join('').trim();
    return r && r !== l.trim() ? r : null;
  });
  return { lines: out, complete };
}
