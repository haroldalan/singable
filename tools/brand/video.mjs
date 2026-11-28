// Records Singable's promo video scenes with the live harness (tools/live/driver.mjs running a
// dev build): each scene plays a song from a given second for a few seconds, running timed
// steps (dev-kit calls, e.g. a mode change), and keeps the lyrics view only (never the page's top
// bar or the player bar: the account's picture and the cover). Each becomes
// .live/video/<scene>.mp4 (30 fps, sharp, silent) with the song's colours in <scene>.json.
// Composed into the video by tools/brand/promo.mjs.
//   node tools/brand/video.mjs [scene …]      (default: every scene)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, '.live/video');
const SCALE = 1.5; // 1280 × 800 css px, recorded at 1920 × 1200
// Keeps Spotify's header (and so the mode switcher) on screen: it hides when the pointer rests.
const KEEP = 'window.__keep=setInterval(()=>{const x=600+Math.random()*80, y=95+Math.random()*10; const el=document.elementFromPoint(x,y); el&&el.dispatchEvent(new MouseEvent("mousemove",{bubbles:true,clientX:x,clientY:y})); el&&el.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,clientX:x,clientY:y}));},250)';
const UNKEEP = 'clearInterval(window.__keep)';
const two = { allLines: false, twoLines: true, wordSweep: true };
export const SCENES = {
  hero: { song: 'How You Like That BLACKPINK', settings: { mode: 'romanized', targetLang: 'en', ...two }, from: 13.4, ms: 12600,
    steps: [[5200, "__skDev.mode('translated')"], [8400, "__skDev.mode('original')"], [10600, "__skDev.mode('romanized')"]] },
  three: { song: 'Tempo EXO', settings: { mode: 'romanized', allLines: true, targetLang: 'en', wordSweep: true }, from: 39, ms: 8200 },
  language: { song: 'SIGNAL TWICE', settings: { mode: 'translated', targetLang: 'id', ...two }, from: 30, ms: 7600 },
  jpop: { song: 'アイドル YOASOBI', settings: { mode: 'romanized', targetLang: 'en', ...two }, from: 28, ms: 7600 },
  tamil: { song: 'Senjudare Sai Abhyankkar', settings: { mode: 'romanized', allLines: true, targetLang: 'en', wordSweep: true }, from: 124, ms: 7600 },
  hindi: { song: 'Tum Hi Ho Arijit Singh', settings: { mode: 'original', targetLang: 'en', ...two }, from: 60, ms: 6600 },
  found: { song: 'New Kids Bear Ghost', settings: { mode: 'romanized', targetLang: 'en', ...two }, from: 45, ms: 6600 },
};

const sleep = (t) => new Promise((r) => setTimeout(r, t));
async function drv(cmd, args = {}) {
  const res = await fetch('http://127.0.0.1:9444/', { method: 'POST', body: JSON.stringify({ cmd, ...args }) });
  const d = await res.json();
  if (!d.ok) throw new Error(`${cmd}: ${d.error}`);
  return d.out;
}
const ev = async (js) => { const o = await drv('eval', { js }); try { return JSON.parse(o); } catch { return o; } };
async function waitFor(js, pred, t = 20000) {
  const end = Date.now() + t; let v;
  while (Date.now() < end) { try { v = await ev(js); if (pred(v)) return v; } catch {} await sleep(500); }
  return v;
}
const BTN = '[data-testid=control-button-playpause]';
const playing = async () => (await ev(`document.querySelector("${BTN}").getAttribute("aria-label")`)) !== 'Play';
async function playPause() {
  const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}))(document.querySelector("${BTN}").getBoundingClientRect()))`);
  await drv('clickAt', at);
  await sleep(700);
}

async function record(name, s) {
  await drv('viewport', { width: 1280, height: 800, scale: SCALE });
  await ev(`__skDev.settings(${JSON.stringify(s.settings)}).then(()=>1)`);
  const now = await ev('Promise.resolve(__skDev.state()).then(s=>s.playing&&s.playing.name)');
  if (!now || !s.song.toLowerCase().startsWith(now.toLowerCase())) {
    await ev(`(location.assign("https://open.spotify.com/search/"+encodeURIComponent(${JSON.stringify(s.song)})+"/tracks"),1)`);
    await sleep(2500);
    await waitFor('!!document.querySelector("[data-testid=tracklist-row]")', (v) => v === true);
    await sleep(500);
    await ev('(()=>{const r=document.querySelector("[data-testid=tracklist-row]"); r.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})); return 1})()');
    await sleep(2500);
    await drv('viewport', { width: 1280, height: 800, scale: SCALE });
  }
  await ev('(()=>{const b=document.querySelector("[data-testid=lyrics-button]"); if(b && b.getAttribute("data-active")!=="true") b.click(); return 1})()');
  await waitFor('Promise.resolve(__skDev.state()).then(s=>{const k=s.kinds[s.playing.id]; return !!(k&&k.times)})', (v) => v === true);
  if (await playing()) await playPause();
  // Seek by clicking the progress bar, checked and tried again (a click can land a little off).
  const len = Number(await ev('document.querySelector("[data-testid=playback-progressbar] input[type=range]").getAttribute("max")')) / 1000;
  const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width*${s.from / len}),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=playback-progressbar]").getBoundingClientRect()))`);
  for (let i = 0; i < 4; i++) {
    await drv('clickAt', at);
    await sleep(900);
    if (await playing()) await playPause();
    const pos = parseFloat(await ev('document.querySelector("[data-testid=playback-progressbar] [style*=\'--progress-bar-transform\']").style.getPropertyValue("--progress-bar-transform")')) / 100 * len;
    if (Math.abs(pos - s.from) < 1.2) break;
  }
  // Translations and the original script settle while paused.
  await waitFor('document.querySelectorAll("[data-sk-wait]").length', (v) => v === 0);
  // A view scrolled away from the line being sung (Spotify shows its Sync button): back to it.
  await ev('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Sync"); if(b) b.click(); return !!b})()');
  await sleep(800);
  await drv('hover', { x: 1272, y: 24 }).catch(() => {});
  await sleep(600);
  const colours = await ev('(()=>{ const lines=[...document.querySelectorAll("[data-testid=lyrics-line]")]; const cs=getComputedStyle(lines[0]); return JSON.stringify({ base: cs.getPropertyValue("--lyrics-color-background").trim(), glow: getComputedStyle(lines[lines.length-1]).color }) })()');
  const steps = [[0, KEEP], ...(s.steps ?? []), [s.ms - 100, UNKEEP]];
  const js = `(document.querySelector("${BTN}").click(), ${steps.map(([t, x]) => `setTimeout(()=>{${x}}, ${t})`).join(', ')}, 1)`;
  const frames = join(ROOT, '.live/frames');
  rmSync(frames, { recursive: true, force: true });
  await drv('frames', { js, ms: s.ms, maxWidth: 1280 * SCALE, quality: 92 });
  if (await playing()) await playPause();

  // The frames (named by ms from the start) into a constant 30 fps, cropped to the lyrics view.
  const files = readdirSync(frames).filter((f) => /^\d+\.jpg$/.test(f)).sort();
  const ms = (f) => Number(f.slice(0, -4));
  const list = files.map((f, i) => `file '${join(frames, f)}'\nduration ${(((files[i + 1] ? ms(files[i + 1]) : ms(f) + 33) - ms(f)) / 1000).toFixed(3)}`).join('\n');
  writeFileSync(join(frames, 'list.txt'), `${list}\nfile '${join(frames, files[files.length - 1])}'\n`);
  const fw = Number(execFileSync('python3', ['-c', `from PIL import Image; print(Image.open(${JSON.stringify(join(frames, files[0]))}).size[0])`]).toString());
  const k = fw / 1280;
  const even = (n) => Math.round(n * k / 2) * 2;
  const crop = `crop=${even(1264)}:${even(646)}:${even(8)}:${even(64)}`;
  mkdirSync(OUT, { recursive: true });
  const out = join(OUT, `${name}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'),
    '-vf', `${crop},fps=30,format=yuv420p`, '-c:v', 'libx264', '-crf', '14', '-preset', 'slow', '-an', out]);
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ song: s.song, ...colours }, null, 1));
  console.log(out, `${files.length} frames`, colours.base, colours.glow);
}

const want = process.argv.slice(2);
for (const [name, s] of Object.entries(SCENES)) if (!want.length || want.includes(name)) await record(name, s);
await drv('viewport', {});
