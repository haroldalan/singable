// The lyrics benchmark's summary (tools/live/bench.mjs run): markdown on stdout.
//   node tools/live/bench-report.mjs [results.jsonl]
//
// A copy is judged against Spotify's own lyrics (where Spotify has them):
//   right:  most of its words are Spotify's (cover >= 0.5 and own >= 0.4), or most of Spotify's
//           line starts have one of its lines within a second (timing >= 0.6)
//   wrong:  few of Spotify's words (cover < 0.25) and its line times don't agree either
//   unsure: in between (romanized against native text, a short song, another transcription)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), 'bench-out', 'results.jsonl');
// The last line for each song (a song tried again after it came back unanswered).
const last = new Map(readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.id, r]));
const rows = [...last.values()].filter((r) => r.song);
const errors = [...last.values()].filter((r) => !r.song);

const verdict = (v) => {
  if (!v) return null;
  if ((v.cover >= 0.5 && v.own >= 0.4) || (v.timing ?? 0) >= 0.6) return 'right';
  if (v.cover < 0.25 && (v.timing == null || v.timing < 0.3)) return 'wrong';
  return 'unsure';
};
const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const count = (xs, f) => xs.filter(f).length;
const name = (r) => `${r.title} · ${r.artists[0] ?? ''}`;
/** Spotify's lines are romanized: the song is in another script, and most of its lines aren't in it. */
const romanized = (r) => !!r.script && r.spotify && (r.spotify.inScript ?? 1) < 0.5 && (r.spotify.romanized ?? 0) >= 0.3;

function section(title, rs) {
  const out = [`## ${title} (${rs.length} songs)`, ''];
  const sp = rs.filter((r) => r.spotify);
  const spNone = rs.filter((r) => !r.spotify);
  const nonLatin = sp.filter((r) => r.script);
  out.push('**Spotify**', '');
  out.push(`- Has lyrics: ${sp.length} (${pct(sp.length, rs.length)}); synced: ${count(sp, (r) => r.spotify.synced)}`);
  out.push(`- Songs in a non-Latin script with Spotify lyrics: ${nonLatin.length}; Spotify's lines romanized: ${count(nonLatin, romanized)} (${pct(count(nonLatin, romanized), nonLatin.length)})`);
  out.push('');

  out.push('**Our search, as if Spotify had nothing**', '');
  const found = rs.filter((r) => r.ours?.has);
  out.push(`- Finds a copy: ${found.length} (${pct(found.length, rs.length)}); synced: ${count(found, (r) => r.ours.synced)}; mostly in the song's script (non-Latin songs): ${count(found, (r) => r.script && (r.ours.inScript ?? 0) >= 0.5)} of ${count(found, (r) => r.script)}`);
  const judged = found.filter((r) => r.ours.vsSpotify);
  const v = (k) => count(judged, (r) => verdict(r.ours.vsSpotify) === k);
  out.push(`- Against Spotify's lyrics (${judged.length} songs): right ${v('right')}, unsure ${v('unsure')}, wrong ${v('wrong')}`);
  out.push(`- By source: ${Object.entries(found.reduce((m, r) => { const s = r.ours.source.replace(/^.* via /, ''); return { ...m, [s]: (m[s] ?? 0) + 1 }; }, {})).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  out.push(`- Spotify has none (${spNone.length}): we find ${count(spNone, (r) => r.ours?.has)}, synced ${count(spNone, (r) => r.ours?.has && r.ours.synced)}`);
  out.push('');

  out.push('**Each source**', '', '| Source | Has it | Synced | In the song\'s script | Right / unsure / wrong |', '|---|---|---|---|---|');
  for (const src of ['YouTube Music', 'Unison', 'LRCLIB', 'NetEase']) {
    const copies = rs.map((r) => (src === 'NetEase' ? r.netease : r.each?.find((e) => e.source === src))).filter((c) => c?.has);
    const nl = rs.filter((r) => r.script).map((r) => (src === 'NetEase' ? r.netease : r.each?.find((e) => e.source === src))).filter((c) => c?.has);
    const vs = copies.filter((c) => c.vsSpotify);
    out.push(`| ${src} | ${copies.length} (${pct(copies.length, rs.length)}) | ${count(copies, (c) => c.synced)} | ${count(nl, (c) => (c.inScript ?? 0) >= 0.5)} of ${nl.length} | ${count(vs, (c) => verdict(c.vsSpotify) === 'right')} / ${count(vs, (c) => verdict(c.vsSpotify) === 'unsure')} / ${count(vs, (c) => verdict(c.vsSpotify) === 'wrong')} |`);
  }
  out.push('');

  // What NetEase would add: where our search has nothing, only an unsynced copy, or a wrong one;
  // and where Spotify is romanized and our sources have no copy in the song's own script.
  const ne = (r) => r.netease?.has && verdict(r.netease.vsSpotify) !== 'wrong';
  const fills = rs.filter((r) => ne(r) && (!r.ours?.has || (!r.ours.synced && r.netease.synced) || verdict(r.ours.vsSpotify) === 'wrong'));
  const nativeGap = rs.filter((r) => romanized(r) && !r.each?.some((e) => e.has && (e.inScript ?? 0) >= 0.5));
  const nativeFill = nativeGap.filter((r) => ne(r) && (r.netease.inScript ?? 0) >= 0.5);
  out.push('**What NetEase would add**', '');
  out.push(`- Fills a gap in our search (none, unsynced only, or wrong): ${fills.length}${fills.length ? `: ${fills.map(name).join('; ')}` : ''}`);
  out.push(`- Spotify romanized and no copy in the song's script from our sources: ${nativeGap.length}; NetEase has one: ${nativeFill.length}${nativeFill.length ? `: ${nativeFill.map(name).join('; ')}` : ''}`);
  out.push(`- NetEase copies our matcher took that look wrong: ${count(rs, (r) => r.netease?.has && verdict(r.netease.vsSpotify) === 'wrong')}`);
  out.push('');

  const misses = rs.filter((r) => !r.ours?.has || verdict(r.ours.vsSpotify) === 'wrong');
  if (misses.length) {
    out.push('**Our misses**', '');
    for (const r of misses) out.push(`- ${name(r)}: ${!r.ours?.has ? 'nothing found' : `wrong copy (${r.ours.source}, cover ${r.ours.vsSpotify.cover}, timing ${r.ours.vsSpotify.timing})`}${r.spotify ? '' : ', Spotify has none'}${r.complete === false ? ', a source failed' : ''}`);
    out.push('');
  }
  const unsure = found.filter((r) => verdict(r.ours.vsSpotify) === 'unsure');
  if (unsure.length) {
    out.push('**Unsure (to listen to)**', '');
    for (const r of unsure) out.push(`- ${name(r)}: ${r.ours.source}, ${r.ours.vsSpotify.via}, cover ${r.ours.vsSpotify.cover}, own ${r.ours.vsSpotify.own}, timing ${r.ours.vsSpotify.timing}`);
    out.push('');
  }
  return out.join('\n');
}

const lists = [...new Set(rows.flatMap((r) => r.playlists))];
console.log(`# Lyrics benchmark\n\n${rows.length} songs from ${lists.length} playlists (${lists.join(', ')}), ${rows[0]?.at.slice(0, 10) ?? ''}. Errors: ${errors.length}.\n`);
console.log(section('All songs', rows));
for (const l of lists) console.log(section(l, rows.filter((r) => r.playlists.includes(l))));
const slow = rows.map((r) => r.ms ?? {});
for (const s of ['ytm', 'lrclib', 'unison']) {
  const v = slow.map((m) => m[s]).filter(Number.isFinite).sort((a, b) => a - b);
  if (v.length) console.log(`- ${s}: median ${v[v.length >> 1]} ms, slowest ${v.at(-1)} ms`);
}
