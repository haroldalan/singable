// Unison (unison.betterlyrics.org): Better Lyrics' open database of community-synced lyrics,
// read with no key or sign-in (any site may ask: it answers with Access-Control-Allow-Origin
// *, so no browser permission is needed). Looked up by the song's ISRC (the same recording,
// exactly), else by title and artist. Its terms let open-source apps free to every user read
// it, and ask that each song credit "Lyrics from Unison" and the person who submitted it, both
// linked (https://unison.betterlyrics.org/docs, by 7 February 2027): `credit` carries both.
//
// Entries come in three formats: TTML (most of them, timed word by word, "richsync", or line
// by line), LRC (line by line) and plain text. Lines are what Singable shows; the word
// timings are read too (`words`) but not shown yet.
import type { LyricLine, LyricsCredit, TimedWord, TrackMeta } from '../../shared/types';
export type { TimedWord };
import { durationOk, isMatch } from './match';
import { parseLrc, plainLines } from './lrc';
import { tracked } from '../health';

const BASE = 'https://unison.betterlyrics.org';

export interface UnisonLyrics {
  lines: LyricLine[];
  synced: boolean;
  /** Per line, its words with their times, when the entry is timed word by word. */
  words?: TimedWord[][];
  /** Who to thank, and where (the song's page on Unison, the submitter's name and page): shown with the lyrics, linked (Unison's terms). */
  credit: LyricsCredit;
  /** The entry is this recording (its ISRC), not only a song of the same name. */
  exact: boolean;
  language: string | null;
}

interface Entry {
  videoId?: string;
  song?: string;
  artist?: string;
  lyrics?: string;
  format?: string;
  syncType?: string;
  language?: string;
  matchedBy?: string;
  submitter?: { keyId?: string; displayName?: string } | null;
}

/** "1:02.5", "0:19.737", "01:02:03.250", "12.5s", "250ms", "12.5": milliseconds; NaN for anything else. */
export function parseClock(s: string | undefined | null): number {
  const t = (s ?? '').trim();
  let m = /^(\d+(?:\.\d+)?)ms$/.exec(t);
  if (m) return Math.round(Number(m[1]));
  m = /^(\d+(?:\.\d+)?)s?$/.exec(t);
  if (m) return Math.round(Number(m[1]) * 1000);
  m = /^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(t);
  if (m) return Math.round(((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000);
  return NaN;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/**
 * A line that is only a web address: someone's link to the lyrics elsewhere, not lyrics. An
 * entry for 青のすみか was nothing but "https://genius.com/…" (found 2026-12-19).
 */
export const isLink = (text: string) => /^\s*(?:https?:\/\/|www\.)\S+\s*$/i.test(text);

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/**
 * TTML's lines, read without a DOM (the extension's background has none in Chrome): each
 * <p> is a line, starting at its `begin`; its text is every text inside it, spans included,
 * with the spaces between them (backing vocals come in their own brackets). Its words are the
 * spans that carry a `begin`. A whole song's duration (the body's `dur`), when given.
 */
export function parseTtml(ttml: string): { lines: LyricLine[]; words: TimedWord[][]; durationMs: number | null; timed: boolean } {
  const lines: LyricLine[] = [];
  const words: TimedWord[][] = [];
  for (const p of ttml.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const inner = p[2];
    // Backing vocals (ttm:role="x-bg") come right after the last word, with no space: one is
    // put before them ("rise (rise)", not "rise(rise)").
    const spaced = inner.replace(/<br\s*\/?>/g, ' ').replace(/<span\b[^>]*ttm:role="x-bg"[^>]*>/g, ' ');
    const text = decode(spaced.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').replace(/\s+([)\]])/g, '$1').trim();
    if (!text) continue;
    const start = parseClock(attr(p[1], 'begin'));
    lines.push({ startMs: Number.isFinite(start) ? start : 0, text });
    const timed: TimedWord[] = [];
    for (const s of inner.matchAll(/<span\b([^>]*)>([^<]*)<\/span>/g)) {
      const b = parseClock(attr(s[1], 'begin'));
      const e = parseClock(attr(s[1], 'end'));
      const w = decode(s[2]);
      if (Number.isFinite(b) && w.trim()) timed.push({ startMs: b, endMs: Number.isFinite(e) ? e : b, text: w });
    }
    words.push(timed);
  }
  const dur = parseClock(/<body\b[^>]*\sdur="([^"]*)"/.exec(ttml)?.[1]);
  return { lines, words, durationMs: Number.isFinite(dur) ? dur : null, timed: lines.some((l) => l.startMs > 0) };
}

/** An entry's lines, whether they are timed, and its word timings, by its format. */
export function linesOf(e: Entry): { lines: LyricLine[]; synced: boolean; words?: TimedWord[][]; durationMs: number | null } {
  const raw = e.lyrics ?? '';
  if (e.format === 'ttml' || /^\s*<tt\b/.test(raw)) {
    const t = parseTtml(raw);
    const wordTimed = e.syncType === 'richsync' && t.words.some((w) => w.length > 1);
    return { lines: t.lines, synced: t.timed, ...(wordTimed ? { words: t.words } : {}), durationMs: t.durationMs };
  }
  if (e.format === 'lrc' || /^\s*\[\d+:\d+/.test(raw)) {
    const lines = parseLrc(raw);
    return { lines, synced: lines.some((l) => l.startMs > 0), durationMs: null };
  }
  return { lines: plainLines(raw), synced: false, durationMs: null };
}

/**
 * Unison's best entry for a song, or null. By ISRC when the song has one (with its title and
 * artist, which Unison falls back to for an ISRC it doesn't know), else by title, artist and
 * length. An entry not matched by ISRC must be the song by its title and artist, and its
 * timing is kept only when its length agrees with the recording's (within 3 s): another
 * release's timing would drift.
 */
export async function unison(meta: TrackMeta, fetchImpl: typeof fetch = fetch): Promise<UnisonLyrics | null> {
  const q = new URLSearchParams();
  if (meta.isrc) q.set('isrc', meta.isrc);
  q.set('song', meta.name);
  if (meta.artists[0]) q.set('artist', meta.artists[0]);
  if (!meta.isrc && meta.durationMs) q.set('duration', String(Math.round(meta.durationMs / 1000)));
  const entry = await tracked('unison', async () => {
    const res = await fetchImpl(`${BASE}/lyrics?${q}`, {
      credentials: 'omit',
      ...(typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(10_000) } : {}),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Unison HTTP ${res.status}`);
    const body = (await res.json()) as { success?: boolean; data?: Entry };
    return body.success && body.data?.lyrics ? body.data : null;
  });
  if (!entry) return null;
  const exact = entry.matchedBy === 'isrc';
  if (!exact && !isMatch(meta, { title: entry.song ?? '', artist: entry.artist ?? '' })) return null;
  const read = linesOf(entry);
  const kept = read.lines.map((l) => !isLink(l.text));
  const lines = read.lines.filter((_, i) => kept[i]);
  const words = read.words?.filter((_, i) => kept[i]);
  if (!lines.some((l) => l.text.trim())) return null;
  const sameLength = read.durationMs == null ? exact : durationOk(meta.durationMs, read.durationMs / 1000);
  const synced = read.synced && sameLength;
  const keyId = entry.submitter?.keyId;
  return {
    lines: synced ? lines : lines.map((l) => ({ startMs: 0, text: l.text })),
    synced,
    ...(synced && words ? { words } : {}),
    credit: {
      url: entry.videoId ? `${BASE}/song/${encodeURIComponent(entry.videoId)}` : BASE,
      ...(entry.submitter?.displayName ? { by: entry.submitter.displayName } : {}),
      ...(keyId ? { byUrl: `${BASE}/curator/${encodeURIComponent(keyId)}` } : {}),
    },
    exact,
    language: entry.language ?? null,
  };
}
