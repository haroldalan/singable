// Lyrics benchmark for the songs Singable's listeners play, in the live harness (driver.mjs with
// a dev kit build). Per song, from its track page (nothing is played): what Spotify has (synced?
// in the song's own script or romanized?), what our lyrics search would find if Spotify had
// nothing, what each source has, and what NetEase would add; every copy judged against
// Spotify's own lyrics where it has them (__skDev.bench, src/devkit/bench.ts).
//
//   node tools/live/bench.mjs tracks <playlistId> [...]   list the playlists' songs (out/tracks.json)
//   node tools/live/bench.mjs run [limit]                 bench the listed songs (out/results.jsonl; resumes)
//   node tools/live/bench-report.mjs                      the summary
//
// Only numbers and song names are written: no lyrics.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'bench-out');
const TRACKS = join(OUT, 'tracks.json');
const RESULTS = join(OUT, 'results.jsonl');
/** Between songs: Spotify's own requests for each track page, and NetEase's, stay unhurried. */
const PACE_MS = Number(process.env.BENCH_PACE_MS ?? 2500);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function drv(cmd, args = {}) {
  const res = await fetch('http://127.0.0.1:9444/', { method: 'POST', body: JSON.stringify({ cmd, ...args }) });
  const d = await res.json();
  if (!d.ok) throw new Error(`${cmd}: ${d.error}`);
  return d.out;
}
const ev = async (js) => { const o = await drv('eval', { js }); try { return JSON.parse(o); } catch { return o; } };
const spa = (path) => ev(`(history.pushState({}, '', ${JSON.stringify(path)}), dispatchEvent(new PopStateEvent('popstate')), 1)`);
const clock = (s) => { const p = String(s ?? '').split(':').map(Number); return p.length === 2 && p.every(Number.isFinite) ? p[0] * 60 + p[1] : null; };

/** A playlist's songs: id, title, artists, length (from its rows; scrolled until no new rows come). */
async function playlist(id) {
  await spa('/');
  await sleep(800);
  await spa(`/playlist/${id}`);
  let name = null;
  for (let i = 0; i < 30 && !name; i++) {
    await sleep(500);
    name = await ev(`(document.querySelector('[data-testid="playlist-page"] h1, main h1')||{}).textContent || null`).catch(() => null);
  }
  const rows = new Map();
  let still = 0;
  for (let i = 0; i < 80 && still < 4; i++) {
    const got = await ev(`JSON.stringify([...document.querySelectorAll('[data-testid="tracklist-row"]')].map(r => {
      const a = r.querySelector('a[href*="/track/"]');
      const artists = [...r.querySelectorAll('a[href*="/artist/"]')].map(x => x.textContent.trim());
      const times = [...r.querySelectorAll('div')].map(d => d.textContent.trim()).filter(t => /^\\d{1,2}:\\d{2}$/.test(t));
      return a && { id: a.getAttribute('href').split('/track/')[1].split('?')[0], title: a.textContent.trim(), artists: [...new Set(artists)], length: times.at(-1) || null };
    }).filter(Boolean))`);
    const before = rows.size;
    for (const r of got) if (!rows.has(r.id)) rows.set(r.id, r);
    still = rows.size === before ? still + 1 : 0;
    // Scroll the main view past the last row drawn (rows are drawn as they come into view).
    await ev(`(() => { const rs = document.querySelectorAll('[data-testid="tracklist-row"]'); rs[rs.length - 1]?.scrollIntoView({ block: 'start' }); return 1 })()`);
    await sleep(700);
  }
  return { id, name, tracks: [...rows.values()].map((t) => ({ ...t, lengthS: clock(t.length) })) };
}

/** NetEase's copies of a song: its search, the results within 4 s of the song's length, their LRC (at most 3). */
async function netease(title, artist, lengthS) {
  const q = encodeURIComponent(`${title} ${artist}`);
  const get = async (url) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`NetEase HTTP ${r.status}`);
    return r.json();
  };
  const s = await get(`https://music.163.com/api/cloudsearch/pc?s=${q}&type=1&limit=10`);
  const songs = (s?.result?.songs ?? []).map((x) => ({ id: x.id, title: x.name, artist: (x.ar ?? []).map((a) => a.name).join(', '), durationS: Math.round((x.dt ?? 0) / 1000) }));
  // Within 4 s of the song's length; the singer's own first (covers by others crowd the results).
  const by = (x) => x.artist.toLowerCase().includes(artist.toLowerCase()) ? 0 : 1;
  const near = (lengthS ? songs.filter((x) => Math.abs(x.durationS - lengthS) <= 4) : songs)
    .sort((a, b) => by(a) - by(b) || Math.abs(a.durationS - (lengthS ?? 0)) - Math.abs(b.durationS - (lengthS ?? 0)));
  const out = [];
  for (const c of near.slice(0, 3)) {
    const l = await get(`https://music.163.com/api/song/lyric?id=${c.id}&lv=1&tv=-1`).catch(() => null);
    out.push({ ...c, lrc: l?.lrc?.lyric ?? '' });
  }
  return { searched: songs.length, near: near.length, candidates: out };
}

async function benchOne(t) {
  await spa(`/track/${t.id}`);
  const ne = await netease(t.title, t.artists[0] ?? '', t.lengthS).catch((e) => ({ error: String(e.message ?? e), candidates: [] }));
  const ask = async (ms) => {
    const t0 = Date.now();
    let r = { pending: 'start' };
    while (r?.pending && Date.now() - t0 < ms) {
      await sleep(1500);
      r = await ev(`__skDev.bench(${JSON.stringify(t.id)}, ${JSON.stringify(ne.candidates)}).then(JSON.stringify, e => JSON.stringify({ error: String(e.message || e) }))`).catch((e) => ({ error: String(e.message ?? e) }));
    }
    return r;
  };
  let r = await ask(12_000);
  // The song's details never reached the page (Spotify had them from an earlier page and asked
  // for nothing): load its track page afresh.
  if (r?.pending) {
    await drv('goto', { url: `https://open.spotify.com/track/${t.id}?bench=${Date.now()}` }); // a new URL: the tab is already on the track URL, and the same URL may not load afresh
    r = await ask(25_000);
  }
  return { ...r, neteaseSearch: { searched: ne.searched ?? 0, near: ne.near ?? 0, ...(ne.error ? { error: ne.error } : {}) } };
}

const [cmd, ...rest] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
if (cmd === 'tracks') {
  const lists = existsSync(TRACKS) ? JSON.parse(readFileSync(TRACKS, 'utf8')) : [];
  for (const id of rest) {
    const p = await playlist(id);
    console.log(`${p.name ?? id}: ${p.tracks.length} songs`);
    const at = lists.findIndex((l) => l.id === id);
    if (at >= 0) lists[at] = p; else lists.push(p);
    writeFileSync(TRACKS, JSON.stringify(lists, null, 1));
  }
} else if (cmd === 'run') {
  const limit = Number(rest[0]) || Infinity;
  const lists = JSON.parse(readFileSync(TRACKS, 'utf8'));
  // Songs that came back unanswered (pending, an error) are tried again; their old line stays, the report reads the last one.
  const done = new Set(existsSync(RESULTS) ? readFileSync(RESULTS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.song).map((r) => r.id) : []);
  const queue = [];
  const seen = new Set();
  for (const l of lists) for (const t of l.tracks) if (!seen.has(t.id)) { seen.add(t.id); queue.push({ ...t, playlists: lists.filter((x) => x.tracks.some((y) => y.id === t.id)).map((x) => x.name ?? x.id) }); }
  const todo = queue.filter((t) => !done.has(t.id)).slice(0, limit);
  console.log(`${queue.length} songs, ${done.size} done, ${todo.length} to go`);
  let n = 0;
  for (const t of todo) {
    const t0 = Date.now();
    let r;
    try { r = await benchOne(t); } catch (e) { r = { error: String(e.message ?? e) }; }
    appendFileSync(RESULTS, JSON.stringify({ id: t.id, title: t.title, artists: t.artists, playlists: t.playlists, at: new Date().toISOString(), ...r }) + '\n');
    n++;
    const sp = r.spotify ? `spotify ${r.spotify.synced ? 'synced' : 'plain'}${r.spotify.inScript != null ? ` ${Math.round(r.spotify.inScript * 100)}% in script` : ''}` : 'spotify none';
    const ours = r.ours?.has ? `ours ${r.ours.source}${r.ours.vsSpotify ? ` cover ${r.ours.vsSpotify.cover} timing ${r.ours.vsSpotify.timing}` : ''}` : 'ours none';
    const ne = r.netease?.has ? `netease ${r.netease.synced ? 'synced' : 'plain'}${r.netease.vsSpotify ? ` cover ${r.netease.vsSpotify.cover}` : ''}` : `netease none (${r.netease?.matched ?? 0}/${r.netease?.candidates ?? 0})`;
    console.log(`${String(n).padStart(3)}/${todo.length} ${(t.title + ' · ' + (t.artists[0] ?? '')).slice(0, 40).padEnd(40)} ${r.error ? 'ERROR ' + r.error : r.pending ? 'PENDING ' + r.pending : `${sp} | ${ours} | ${ne}`}  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await sleep(PACE_MS);
  }
} else {
  console.log('node tools/live/bench.mjs tracks <playlistId> [...] | run [limit]');
}
