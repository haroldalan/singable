// Does a search result describe the song Spotify is playing?
import { transliterate } from 'transliteration';
import { songScript } from '../../shared/scripts';
import { romanizeIndic, supportsIndic } from '../text/indic';
import { romanize as romanizeTamil } from 'tamil-romanizer';

/** Credits and release notes that don't change which recording it is: "(feat. X)", "- Remastered 2011", '(From "Film")'. */
function withoutCredits(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s*[-\u2013\u2014]\s*(from|feat\.?|ft\.?|remaster(ed)?|live|radio edit|single version|mono|stereo)\b.*$/i, '')
    .replace(/\s*[([\uFF08\u3010][^)\]\uFF09\u3011]*(feat|ft\.|from|remaster|version|edit|live|original|soundtrack|ost)[^)\]\uFF09\u3011]*[)\]\uFF09\u3011]/gi, '');
}

const plain = (s: string) => s.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

export function normalizeTitle(s: string): string {
  return plain(withoutCredits(s));
}

export function normalizeArtist(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

const tokens = (s: string) => new Set(s.split(' ').filter(Boolean));

function jaccard(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const t of A) if (B.has(t)) n++;
  return n / (A.size + B.size - n);
}

/** `name` as whole words inside `text`: "iu" in "iu 아이유", never "v" in "olivia rodrigo". */
const hasWords = (text: string, name: string) => ` ${text} `.includes(` ${name} `);

const BRACKETED = /[([\uFF08\u3010]([^)\]\uFF09\u3011]*)[)\]\uFF09\u3011]/g;
const DASH = /\s[-\u2013\u2014]\s/;

/**
 * A title as its name and what is said about it, which is where titles put a version or
 * repeat themselves in another script: "Butter (Hotter Remix)" -> butter + [hotter remix],
 * "봄날 (Spring Day)" -> 봄날 + [spring day]. A title that is nothing but a bracket is its own name.
 */
export function titleParts(title: string): { name: string; notes: string[] } {
  const notes: string[] = [];
  const outside = withoutCredits(title).replace(BRACKETED, (_, inner: string) => { notes.push(inner); return ' '; });
  const [head, ...afterDash] = outside.split(DASH);
  const name = plain(head ?? '');
  if (!name) return { name: normalizeTitle(title), notes: [] };
  return { name, notes: [...notes, ...afterDash].map(plain).filter(Boolean) };
}

/** What `longer` has beyond `shorter`, when it holds it as whole words; null when it doesn't. */
function extraWords(longer: string, shorter: string): string | null {
  const at = ` ${longer} `.indexOf(` ${shorter} `);
  return at < 0 ? null : `${longer.slice(0, at)} ${longer.slice(at + shorter.length)}`.trim();
}

/**
 * How alike two titles are, by their names (titleParts).
 * 1: the same name and the same notes. 0.85: the same name in another version ("Butter" /
 * "Butter (Hotter Remix)"), or the same name given again in another script ("봄날" / "봄날
 * (Spring Day)", "まどろみ" / "まどろみ Madoromi"). Otherwise the words they share: a name
 * that merely starts with the other ("Love" / "Love Story", "Stay" / "Stay With Me") is
 * another song, as are letters inside another word ("Art" in "Heart", 2026-11-14).
 */
export function titleScore(a: string, b: string): number {
  const x = titleParts(a);
  const y = titleParts(b);
  if (!x.name || !y.name) return 0;
  if (x.name === y.name) return x.notes.join('|') === y.notes.join('|') ? 1 : 0.85;
  if (x.notes.includes(y.name) || y.notes.includes(x.name)) return 0.85;
  const [short, long] = x.name.length <= y.name.length ? [x.name, y.name] : [y.name, x.name];
  const extra = extraWords(long, short);
  if (extra && songScript([extra]) !== songScript([short])) return 0.85;
  return jaccard(x.name, y.name);
}

/** An artist's name without what's in brackets: "SONG HA YOUNG (fromis_9)" -> "song ha young". */
const bareArtist = (s: string) => normalizeArtist(s.replace(/[([\uFF08\u3010][^)\]\uFF09\u3011]*[)\]\uFF09\u3011]/g, ' '));
const squash = (s: string) => s.replace(/ /g, '');
const letters = (s: string) => [...squash(s)].sort().join('');

/** A name spaced differently must be at least this long to be found inside a longer one. */
const INSIDE_MIN = 5;
/** A name in another order (its letters, sorted) must be at least this long: short names are anagrams by chance ("Listen" / "Silent"). */
const REORDERED_MIN = 8;

/**
 * The same name written two ways: spaced differently ("SONG HAYOUNG" / "SONG HA YOUNG"), with
 * a word more ("BLACKPINK" / "BLACK PINK Official"), or in the other order ("SONG HA YOUNG" /
 * "Hayoung Song", family name first or last: Korean, Chinese and Japanese names, found live
 * 2026-11-11 on a song YouTube Music credits that way). Never a short name found inside an
 * unrelated longer one ("Mina" in "Carmina Burana Orchestra").
 */
function sameName(a: string, b: string): boolean {
  const x = squash(a);
  const y = squash(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= INSIDE_MIN && short.length * 2 >= long.length && long.includes(short)) return true;
  return short.length >= REORDERED_MIN && letters(a) === letters(b);
}

/** What separates the artists in a credit: "IU & SUGA", "BTS, Halsey", "A feat. B", "A x B", "A、B". */
const CREDIT_SEPARATORS = /\s*(?:[,;&/\u3001\uFF0C\uFF06\u00D7\u30FB]|\s(?:x|and|with|feat\.?|ft\.?|featuring|vs\.?)\s)\s*/iu;

/**
 * The names a credit may hold: the whole of it, each artist between separators, and every run
 * of neighbouring parts (a name can hold a separator itself: "Tyler, The Creator", "Simon &
 * Garfunkel").
 */
export function creditNames(credit: string): string[] {
  const parts = credit.split(CREDIT_SEPARATORS).map((p) => p.trim()).filter(Boolean).slice(0, 8);
  const out = new Set<string>([normalizeArtist(credit)]);
  for (let i = 0; i < parts.length; i++) {
    for (let j = i; j < parts.length; j++) out.add(normalizeArtist(parts.slice(i, j + 1).join(' ')));
  }
  out.delete('');
  return [...out];
}

/** A name found as whole words inside a longer credit, not as an artist of its own. */
const INSIDE_SCORE = 0.8;

/**
 * Best match between any of Spotify's artists and the candidate's artist credit. 1: one of
 * Spotify's artists is one of the credit's names. Names are compared whole, never as letters
 * inside another name: "V" is not in "Olivia Rodrigo", nor "IU" in "Sirius" (2026-11-14).
 */
export function artistScore(artists: string[], candidate: string): number {
  const c = normalizeArtist(candidate);
  if (!c) return 0;
  const names = creditNames(candidate);
  const bare = creditNames(candidate.replace(/[([\uFF08\u3010][^)\]\uFF09\u3011]*[)\]\uFF09\u3011]/g, ' '));
  let best = 0;
  for (const a of artists) {
    const n = normalizeArtist(a);
    if (!n) continue;
    const b = bareArtist(a);
    if (names.includes(n) || bare.includes(n) || (!!b && (names.includes(b) || bare.includes(b)))) return 1;
    if ([...names, ...bare].some((x) => sameName(n, x) || (!!b && sameName(b, x)))) return 1;
    if (hasWords(c, n) || hasWords(n, c) || (!!b && hasWords(c, b))) best = Math.max(best, INSIDE_SCORE);
    best = Math.max(best, jaccard(n, c));
  }
  return best;
}

export const DURATION_TOLERANCE_S = 3;

export function durationOk(spotifyMs: number, candidateS: number | null | undefined): boolean {
  if (!spotifyMs || candidateS == null || !Number.isFinite(candidateS)) return true;
  return Math.abs(spotifyMs / 1000 - candidateS) <= DURATION_TOLERANCE_S;
}

/**
 * A title that names a version without the singing: "(Instrumental)", "Karaoke", "Off Vocal",
 * "Backing Track", "Minus One", カラオケ, オフボーカル.
 */
export function isInstrumentalTitle(s: string): boolean {
  return /\b(instrumental|instr\.|inst\.|karaoke|off[\s-]?vocal|backing\s+track|minus\s+one)(?![\p{L}])/iu.test(s) || /カラオケ|オフボーカル|オリジナル・カラオケ/u.test(s);
}

type Song = { name: string; artists: string[]; durationMs: number };
type Candidate = { title: string; artist: string; durationS?: number | null };

/**
 * A title or name in plain Latin letters, whatever it is written in, for comparing across
 * scripts: one service writes "송하영", the other "Song Ha Young"; one "अरिजीत सिंह", the other
 * "Arijit Singh". Indian scripts by the extension's own romanizers, others by transliteration
 * (fine for Hangul, kana, Cyrillic and Chinese; Japanese kanji come out as Chinese readings,
 * which only the ISRC lookup gets past).
 */
export function latinize(s: string): string {
  const script = songScript([s]);
  if (script === 'Latn') return s;
  try {
    if (script === 'Taml') return romanizeTamil(s);
    return supportsIndic(script) ? romanizeIndic(s, script) : transliterate(s);
  } catch {
    return s;
  }
}

/** Shared pairs of letters, 0 to 1: forgiving of spelling ("yeong" / "young") and word order. */
export function letterPairs(a: string, b: string): number {
  const x = squash(normalizeArtist(a));
  const y = squash(normalizeArtist(b));
  if (x.length < 2 || y.length < 2) return x && x === y ? 1 : 0;
  const pairs = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const A = pairs(x);
  const B = pairs(y);
  let both = 0;
  for (const [g, n] of A) both += Math.min(n, B.get(g) ?? 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
}

/** Titles alike as written, or once both are in Latin letters. */
export function titleAcross(a: string, b: string): number {
  const direct = titleScore(a, b);
  if (direct >= 1) return direct;
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (songScript([x]) === 'Latn' && songScript([y]) === 'Latn') return direct;
  return Math.max(direct, letterPairs(latinize(x), latinize(y)));
}

/** Artists alike as written, or once both are in Latin letters (group names in brackets left out). */
export function artistAcross(artists: string[], candidate: string): number {
  let best = artistScore(artists, candidate);
  if (best >= 1) return best;
  // Only across scripts: two names in Latin letters keep the stricter comparison above.
  const theirs = bareArtist(candidate);
  for (const a of artists) {
    const ours = bareArtist(a);
    if (songScript([ours]) === 'Latn' && songScript([theirs]) === 'Latn') continue;
    best = Math.max(best, letterPairs(latinize(ours), latinize(theirs)));
  }
  return best;
}

export interface Evidence {
  ok: boolean;
  /** For choosing between acceptable candidates: higher is better. */
  score: number;
  title: number;
  artist: number;
  /** Seconds between the two lengths, null when the candidate's is unknown. */
  delta: number | null;
}

const REJECT: Evidence = { ok: false, score: 0, title: 0, artist: 0, delta: null };

/**
 * Whether a candidate is the song Spotify is playing, and how sure. A length more than 3 s off,
 * or one an instrumental and the other not, rules it out. Otherwise title and artist must both
 * match well, as before; only when the lengths agree within 2 s may one of them be weaker (a
 * name written in another script, another spelling, another order).
 */
export function matchEvidence(meta: Song, c: Candidate): Evidence {
  if (isInstrumentalTitle(meta.name) !== isInstrumentalTitle(c.title)) return REJECT;
  const delta = meta.durationMs && c.durationS != null && Number.isFinite(c.durationS) ? Math.abs(meta.durationMs / 1000 - c.durationS) : null;
  if (delta !== null && delta > DURATION_TOLERANCE_S) return REJECT;
  const title = titleAcross(meta.name, c.title);
  const artist = artistAcross(meta.artists, c.artist);
  const tight = delta !== null && delta <= 2;
  const ok = (title >= 0.8 && artist >= 0.5) || (tight && title >= 0.8 && artist >= 0.3) || (tight && title >= 0.6 && artist >= 0.8);
  const fit = delta === null ? 0.4 : delta <= 1 ? 1 : delta <= 2 ? 0.8 : 0.6;
  return { ok, score: 0.5 * title + 0.3 * artist + 0.2 * fit, title, artist, delta };
}

export function isMatch(meta: Song, c: Candidate): boolean {
  return matchEvidence(meta, c).ok;
}

/** The best acceptable candidate, not merely the first. */
export function bestMatch<T extends Candidate>(meta: Song, candidates: T[]): T | null {
  let best: T | null = null;
  let bestScore = -1;
  for (const c of candidates) {
    const e = matchEvidence(meta, c);
    if (e.ok && e.score > bestScore) {
      best = c;
      bestScore = e.score;
    }
  }
  return best;
}

/**
 * The top result of a search by ISRC (the code of the exact recording): the same recording when
 * its length agrees within 3 s and its title or artist agrees at all. A search for a code the
 * service doesn't know still returns something, and songs cluster at 3 to 4 minutes.
 */
export function isrcHit(meta: Song, top: Candidate | undefined): boolean {
  if (!top || isInstrumentalTitle(meta.name) !== isInstrumentalTitle(top.title)) return false;
  if (!meta.durationMs || top.durationS == null || Math.abs(meta.durationMs / 1000 - top.durationS) > DURATION_TOLERANCE_S) return false;
  return titleAcross(meta.name, top.title) >= 0.5 || artistAcross(meta.artists, top.artist) >= 0.5;
}

/** An ISRC as Spotify gives it: 2 letters, 3 letters or digits, 7 digits. */
export const isIsrc = (s: string | undefined): s is string => !!s && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(s.toUpperCase());

/** "4:11" / "1:02:03" -> seconds. */
export function parseClock(s: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  return (Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3]);
}
