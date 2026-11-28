// Records Singable on Spotify as a GIF for the README, with the live harness (driver.mjs, a
// dev build): plays a song from a given second for a few seconds, running `steps` (dev-kit calls
// at given ms, e.g. a mode change), and keeps the lyrics view only (never the page's top bar or
// the player bar: the account's picture and the cover). ffmpeg makes the GIF (two passes, a
// palette of its own).
//   node tools/brand/gif.mjs <out.gif> "<song artist>" '<settings json>' <from s> <ms> '[[ms,"js"],…]' [width]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const [out, query, settingsJson = '{}', from = '10', ms = '8000', stepsJson = '[]', width = '960'] = process.argv.slice(2);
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
const playing = async () => (await ev(`document.querySelector("[data-testid=control-button-playpause]").getAttribute("aria-label")`)) !== 'Play';
async function playPause() {
  const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=control-button-playpause]").getBoundingClientRect()))`);
  await drv('clickAt', at);
  await sleep(700);
}

await drv('viewport', { width: 1280, height: 820, scale: 1 });
await ev(`__skDev.settings(${settingsJson}).then(()=>1)`);
const now = await ev(`Promise.resolve(__skDev.state()).then(s=>s.playing&&s.playing.name)`);
if (!now || !query.toLowerCase().startsWith(now.toLowerCase())) {
  await ev(`(location.assign("https://open.spotify.com/search/"+encodeURIComponent(${JSON.stringify(query)})+"/tracks"),1)`);
  await sleep(2500);
  await waitFor(`!!document.querySelector("[data-testid=tracklist-row]")`, (v) => v === true);
  await sleep(500);
  await ev(`(()=>{const r=document.querySelector("[data-testid=tracklist-row]"); r.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})); return 1})()`);
  await sleep(2500);
  await drv('viewport', { width: 1280, height: 820, scale: 1 });
}
await ev(`(()=>{const b=document.querySelector("[data-testid=lyrics-button]"); if(b && b.getAttribute("data-active")!=="true") b.click(); return 1})()`);
await waitFor(`Promise.resolve(__skDev.state()).then(s=>{const k=s.kinds[s.playing.id]; return !!(k&&k.times)})`, (v) => v === true);
if (await playing()) await playPause();
const len = Number(await ev(`document.querySelector("[data-testid=playback-progressbar] input[type=range]").getAttribute("max")`)) / 1000;
const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width*${Number(from) / len}),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=playback-progressbar]").getBoundingClientRect()))`);
for (let i = 0; i < 4; i++) {
  await drv('clickAt', at);
  await sleep(900);
  if (await playing()) await playPause();
  const pos = parseFloat(await ev(`document.querySelector("[data-testid=playback-progressbar] [style*='--progress-bar-transform']").style.getPropertyValue("--progress-bar-transform")`)) / 100 * len;
  if (Math.abs(pos - Number(from)) < 1.2) break;
}
await waitFor(`document.querySelectorAll("[data-sk-wait]").length`, (v) => v === 0);
await drv('hover', { x: 1272, y: 24 }).catch(() => {});
await sleep(600);
// Play (the page has had a real click, so a click from its own code plays) and run the steps.
const steps = JSON.parse(stepsJson);
const js = `(document.querySelector("[data-testid=control-button-playpause]").click(), ${steps.map(([t, s]) => `setTimeout(()=>{${s}}, ${t})`).join(', ') || '0'}, 1)`;
const frames = join(ROOT, '.live/frames');
rmSync(frames, { recursive: true, force: true });
await drv('frames', { js, ms: Number(ms) });
if (await playing()) await playPause();

// The frames (named by their ms from the start) into a constant 15 fps, the lyrics view cropped.
const files = readdirSync(frames).filter((f) => /^\d+\.jpg$/.test(f)).sort();
const fw = Number(execFileSync('python3', ['-c', `from PIL import Image; print(Image.open(${JSON.stringify(join(frames, files[0]))}).size[0])`]).toString());
const k = fw / 1280;
const list = files.map((f, i) => `file '${join(frames, f)}'\nduration ${((Number(files[i + 1]?.slice(0, -4) ?? Number(f.slice(0, -4)) + 66) - Number(f.slice(0, -4))) / 1000).toFixed(3)}`).join('\n');
writeFileSync(join(frames, 'list.txt'), list + `\nfile '${join(frames, files[files.length - 1])}'\n`);
const crop = `crop=${Math.round(1264 * k)}:${Math.round(668 * k)}:${Math.round(8 * k)}:${Math.round(64 * k)}`;
const vf = `${crop},fps=15,scale=${width}:-1:flags=lanczos`;
mkdirSync(dirname(out), { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-vf', `${vf},palettegen=max_colors=192:stats_mode=diff`, join(frames, 'palette.png')]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-i', join(frames, 'palette.png'),
  '-lavfi', `${vf}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, '-loop', '0', out]);
console.log(out, `${files.length} frames`, execFileSync('du', ['-h', out]).toString().split('\t')[0]);
