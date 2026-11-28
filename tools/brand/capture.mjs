// Captures Singable on Spotify for the store images and the README, with the live harness
// (tools/live/driver.mjs running with a dev build): plays a song in a given view, pauses partway
// through a line (so it is caught half filled, word by word), and keeps the lyrics view only,
// at twice the pixels, in .live/brand/<name>.png, with the song's colours beside it
// (<name>.json: the view's background and its coming lines' colour, for the templates).
// Never the player bar or the page's top bar: they show the account's picture and the cover.
//   node tools/brand/capture.mjs <name> "<song artist>" '<settings json>' <seconds> [how far filled, 0-1]
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const [name, query, settingsJson = '{}', seconds = '20', pauseAfter = '0.4'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function drv(cmd, args = {}) {
  const res = await fetch('http://127.0.0.1:9444/', { method: 'POST', body: JSON.stringify({ cmd, ...args }) });
  const d = await res.json();
  if (!d.ok) throw new Error(`${cmd}: ${d.error}`);
  return d.out;
}
const ev = async (js) => { const o = await drv('eval', { js }); try { return JSON.parse(o); } catch { return o; } };
async function waitFor(js, pred, ms = 20000, step = 500) {
  const end = Date.now() + ms; let v;
  while (Date.now() < end) { try { v = await ev(js); if (pred(v)) return v; } catch {} await sleep(step); }
  return v;
}
const BTN = `document.querySelector("[data-testid=control-button-playpause]").getAttribute("aria-label")`;
/** A real click on play/pause (Chrome lets a page start sound only after one). */
async function playPause() {
  const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=control-button-playpause]").getBoundingClientRect()))`);
  await drv('clickAt', at);
}

await drv('viewport', { width: 1280, height: 820, scale: 2 });
await ev(`__skDev.settings(${settingsJson}).then(()=>1)`);
const now = await ev(`Promise.resolve(__skDev.state()).then(s=>s.playing&&s.playing.name)`);
const title = query.split(' — ')[0];
if (!now || !query.toLowerCase().startsWith(now.toLowerCase())) {
  await ev(`(location.assign("https://open.spotify.com/search/"+encodeURIComponent(${JSON.stringify(query)})+"/tracks"),1)`);
  await sleep(2500);
  await waitFor(`!!document.querySelector("[data-testid=tracklist-row]")`, (v) => v === true);
  await sleep(500);
  await ev(`(()=>{const r=document.querySelector("[data-testid=tracklist-row]"); r.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})); return 1})()`);
  await sleep(2500);
}
await ev(`(()=>{const b=document.querySelector("[data-testid=lyrics-button]"); if(b && b.getAttribute("data-active")!=="true") b.click(); return 1})()`);
await waitFor(`Promise.resolve(__skDev.state()).then(s=>{const k=s.kinds[s.playing.id]; return !!(k&&k.times)})`, (v) => v === true);
if ((await ev(BTN)) !== 'Play') await playPause();
await sleep(600);
// Seek: the progress bar at seconds / the song's length.
const len = Number(await ev(`document.querySelector("[data-testid=playback-progressbar] input[type=range]").getAttribute("max")`)) / 1000;
const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width*${Number(seconds) / len}),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=playback-progressbar]").getBoundingClientRect()))`);
for (let i = 0; i < 4; i++) {
  await drv('clickAt', at);
  await sleep(900);
  const pos = Number(await ev(`document.querySelector("[data-testid=playback-progressbar] [style*='--progress-bar-transform']").style.getPropertyValue("--progress-bar-transform")`).then(parseFloat)) / 100 * len;
  if (Math.abs(pos - Number(seconds)) < 1.5) break;
  console.error(`seek landed at ${pos.toFixed(1)} s, again`);
}
// Translations and the original script settle while paused; then play into the line and pause.
await waitFor(`document.querySelectorAll("[data-sk-wait]").length`, (v) => v === 0, 20000);
await playPause();
// Pause when a line is about `target` filled and Spotify has scrolled it into the upper half of
// the view (a line it lights late sits low at first); at most 25 s in.
const target = Number(pauseAfter) < 1 ? Number(pauseAfter) : 0.4;
await ev(`new Promise(res=>{ const t0=performance.now(); const tick=()=>{ const sw=document.querySelector("[data-sk-sweep]"); if(sw && !sw.hasAttribute("data-sk-paused")){ const p=Number(getComputedStyle(sw).getPropertyValue("--sk-p")); const r=sw.getBoundingClientRect(); const top=r.top/innerHeight; if(p>=${target} && p<${target}+0.15 && top>0.22 && top<0.5) return res(1); } if(performance.now()-t0>25000) return res(0); requestAnimationFrame(tick); }; tick(); })`);
await playPause();
await sleep(900);
// Move the pointer away (no hover, no tooltip on the progress bar).
await drv('hover', { x: 1272, y: 24 }).catch(() => {});
await sleep(400);
const colours = await ev(`(()=>{ const lines=[...document.querySelectorAll("[data-testid=lyrics-line]")]; const box=lines[0]?.closest("main, section, div[style]")||document.body; let el=lines[0]; let bg="rgba(0, 0, 0, 0)"; while(el && (bg==="rgba(0, 0, 0, 0)"||bg==="transparent")){ el=el.parentElement; bg=el?getComputedStyle(el).backgroundColor:"#000"; } const vars=getComputedStyle(lines[0]).getPropertyValue("--lyrics-color-background").trim(); if (vars) bg=vars; const coming=lines[lines.length-1]; return JSON.stringify({ base:bg, glow:getComputedStyle(coming).color, swept: document.querySelector("[data-sk-sweep]")?.textContent?.slice(0,40) ?? null, slots: (()=>{ const sw=document.querySelector("[data-sk-sweep]")||document.querySelector("[data-sk-lit=now]"); return sw ? { a: sw.getAttribute("data-sk-a"), b: sw.getAttribute("data-sk-b"), c: sw.textContent, big: sw.getAttribute("data-sk-big") } : null })(), p: Number(getComputedStyle(document.querySelector("[data-sk-sweep]")||document.body).getPropertyValue("--sk-p")||0) }) })()`);
const shot = await drv('shot', {});
const out = join(ROOT, '.live/brand', `${name}.png`);
mkdirSync(dirname(out), { recursive: true });
// The lyrics view: below the page's top bar, above the player bar, inside the panel's margins.
execFileSync('python3', ['-c', `from PIL import Image; Image.open(${JSON.stringify(typeof shot === 'string' ? shot : join(ROOT, '.live/shot.png'))}).crop((16,128,2544,1464)).save(${JSON.stringify(out)})`]);
writeFileSync(out.replace(/\.png$/, '.json'), JSON.stringify({ song: title, ...colours }, null, 1));
console.log(out, JSON.stringify(colours));
