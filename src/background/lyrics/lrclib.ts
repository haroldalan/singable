// LRCLIB (lrclib.net): open, crowd-sourced lyrics, synced when available.
import type { TrackMeta } from '../../shared/types';
import { durationOk, isMatch, matchEvidence } from './match';
import { parseLrc, plainLines } from './lrc';
import { expectedScript, otherScripts, type Script } from '../../shared/scripts';
import { mostlyInScript } from '../../shared/lineMix';
import { tracked } from '../health';
import { ensureHeaderRules } from '../net';

const BASE = 'https://lrclib.net/api';
// LRCLIB asks clients to identify themselves; browsers can't set User-Agent, so it accepts this header.
const HEADERS = { 'Lrclib-Client': 'Spotify Karaoke (https://github.com/haroldalan/spotify-karaoke)' };

export interface LrclibRecord {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export interface LrclibResult {
  synced: string | null;
  plain: string | null;
  instrumental: boolean;
}

function getJson<T>(url: string, fetchImpl: typeof fetch): Promise<T | null> {
  return tracked('lrclib', async () => {
    if (typeof chrome !== 'undefined' && fetchImpl === fetch) await ensureHeaderRules();
    // No request waits longer than 10 s: a hung source must not hold a lyrics lookup.
    const res = await fetchImpl(url, { headers: HEADERS, credentials: 'omit', ...(typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(10_000) } : {}) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`LRCLIB HTTP ${res.status}`);
    return (await res.json()) as T;
  });
}

const matches = (r: LrclibRecord, meta: TrackMeta) => isMatch(meta, { title: r.trackName, artist: r.artistName, durationS: r.duration });

/** A record's lines (its synced lyrics when it has them). */
const linesOf = (r: LrclibRecord) => (r.syncedLyrics ? parseLrc(r.syncedLyrics) : plainLines(r.plainLyrics ?? '')).map((l) => l.text);

/** Whether a record's lyrics are written in `script` (most of their lines). */
const inScript = (r: LrclibRecord, script: Script) => mostlyInScript(linesOf(r), script);

/**
 * Every LRCLIB record for this song: the exact lookup, then the search. Records whose
 * duration is off by more than 3 s are left out. `script`: the script the song is written in
 * (not Latin): an exact record that is a romanized copy doesn't end the search, a copy in the
 * song's own script may be among the others.
 */
export async function lrclibCandidates(meta: TrackMeta, fetchImpl: typeof fetch = fetch, opts: { deep?: boolean; script?: Script | null; also?: Script[] } = {}): Promise<LrclibRecord[]> {
  const artist = meta.artists[0] ?? '';
  const exact = new URLSearchParams({
    track_name: meta.name,
    artist_name: artist,
    album_name: meta.album,
    duration: String(Math.round(meta.durationMs / 1000)),
  });
  const out = new Map<number, LrclibRecord>();
  const q = new URLSearchParams({ track_name: meta.name, artist_name: artist });
  const loose = new URLSearchParams({ q: `${meta.name} ${artist}` });
  if (opts.deep) {
    // Every copy is wanted: the three requests at once, not one after another (Spotify's
    // lyrics are being held meanwhile; each takes 0.25 to 0.6 s).
    const [one, found, more] = await Promise.all([
      getJson<LrclibRecord>(`${BASE}/get?${exact}`, fetchImpl),
      getJson<LrclibRecord[]>(`${BASE}/search?${q}`, fetchImpl),
      getJson<LrclibRecord[]>(`${BASE}/search?${loose}`, fetchImpl),
    ]);
    if (one && durationOk(meta.durationMs, one.duration)) out.set(one.id, one);
    for (const r of [...(found ?? []), ...(more ?? [])]) if (matches(r, meta)) out.set(r.id, r);
    return [...out.values()];
  }
  const rec = await getJson<LrclibRecord>(`${BASE}/get?${exact}`, fetchImpl);
  if (rec && durationOk(meta.durationMs, rec.duration)) out.set(rec.id, rec);
  const enough = !!rec?.syncedLyrics && out.size > 0 && (!opts.script || [opts.script, ...(opts.also ?? [])].some((s) => inScript(rec, s)));
  if (enough) return [...out.values()];
  for (const r of (await getJson<LrclibRecord[]>(`${BASE}/search?${q}`, fetchImpl)) ?? []) if (matches(r, meta)) out.set(r.id, r);
  if (!out.size) {
    for (const r of (await getJson<LrclibRecord[]>(`${BASE}/search?${loose}`, fetchImpl)) ?? []) if (matches(r, meta)) out.set(r.id, r);
  }
  return [...out.values()];
}

/**
 * The best record of each kind, not the first: a copy in the song's own script before a
 * romanized one (romanization and translation are far better from the real text), then the
 * one whose title, artist and length agree best.
 */
export function bestRecords(all: LrclibRecord[], meta: TrackMeta, script: Script | null, also: Script[] = []): { synced?: LrclibRecord; plain?: LrclibRecord; instrumental: boolean } {
  const rank = (r: LrclibRecord) =>
    (script && inScript(r, script) ? 10 : also.some((s) => inScript(r, s)) ? 5 : 0) + matchEvidence(meta, { title: r.trackName, artist: r.artistName, durationS: r.duration }).score;
  const ranked = all.map((r) => ({ r, rank: rank(r) })).sort((a, b) => b.rank - a.rank).map((x) => x.r);
  return {
    synced: ranked.find((r) => r.syncedLyrics),
    plain: ranked.find((r) => r.plainLyrics),
    instrumental: all.some((r) => r.instrumental),
  };
}

export async function lrclib(meta: TrackMeta, fetchImpl: typeof fetch = fetch): Promise<LrclibResult | null> {
  const script = expectedScript(meta.languages);
  const also = otherScripts(meta.languages);
  const all = await lrclibCandidates(meta, fetchImpl, { script, also });
  const best = bestRecords(all, meta, script, also);
  if (!best.synced && !best.plain && !best.instrumental) return null;
  return { synced: best.synced?.syncedLyrics || null, plain: best.plain?.plainLyrics || null, instrumental: best.instrumental && !best.synced && !best.plain };
}
