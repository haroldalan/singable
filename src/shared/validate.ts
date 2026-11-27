// Shape checks for what the page script sends. The page world is Spotify's: anything there
// can post messages, so the content script accepts only well-formed, bounded requests.
import type { TrackMeta } from './types';
import type { PageEvents } from '../page/channel';

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const strs = (v: unknown, n: number, max: number): v is string[] => Array.isArray(v) && v.length <= n && v.every((x) => str(x, max));

export function isTrackMeta(v: unknown): v is TrackMeta {
  const m = v as TrackMeta;
  return (
    !!m && typeof m === 'object' &&
    typeof m.id === 'string' && /^[0-9A-Za-z]{22}$/.test(m.id) &&
    str(m.name, 500) && m.name.length > 0 &&
    strs(m.artists, 30, 300) &&
    str(m.album, 500) &&
    typeof m.durationMs === 'number' && m.durationMs >= 0 && m.durationMs < 6 * 3600_000 &&
    strs(m.languages, 10, 20) &&
    typeof m.hasLyrics === 'boolean' &&
    (m.isrc === undefined || str(m.isrc, 20))
  );
}

export interface NativeRequestShape {
  meta: TrackMeta;
  lines: string[];
  times: number[];
  synced: boolean;
}

export function isNativeRequest(v: unknown): v is NativeRequestShape {
  const r = v as NativeRequestShape;
  return (
    !!r && typeof r === 'object' &&
    isTrackMeta(r.meta) &&
    strs(r.lines, 2000, 1000) &&
    Array.isArray(r.times) && r.times.length === r.lines.length && r.times.every((t) => typeof t === 'number' && t >= 0) &&
    typeof r.synced === 'boolean'
  );
}

const ID = /^[0-9A-Za-z]{22}$/;
const KINDS = ['spotify', 'found', 'restored', 'upgraded'];

/**
 * The check for each report from the page. Typed over PageEvents: a report added there without
 * a check here does not compile, so nothing from the page reaches the extension unchecked.
 */
export const EVENT_OK: { [K in keyof PageEvents]: (v: unknown) => v is PageEvents[K] } = {
  meta: isTrackMeta,
  lyrics: (v): v is PageEvents['lyrics'] => {
    const l = v as PageEvents['lyrics'];
    return (
      !!l && typeof l === 'object' && typeof l.id === 'string' && ID.test(l.id) &&
      strs(l.lines, 2000, 1000) &&
      (l.language === null || str(l.language, 20)) &&
      str(l.source, 200) &&
      (l.kind === undefined || KINDS.includes(l.kind))
    );
  },
  missing: (v): v is PageEvents['missing'] => {
    const m = v as PageEvents['missing'];
    return !!m && typeof m === 'object' && typeof m.id === 'string' && ID.test(m.id) && typeof m.found === 'boolean';
  },
  error: (v): v is string => str(v, 2000),
  alive: (v): v is null => v === null,
  clock: (v): v is PageEvents['clock'] => {
    const c = v as PageEvents['clock'];
    return !!c && typeof c === 'object' && typeof c.playing === 'boolean' &&
      [c.ms, c.rate, c.at].every((n) => typeof n === 'number' && Number.isFinite(n)) && c.ms >= 0 && c.rate > 0 && c.rate <= 4;
  },
};
