// Captures the mini player for the store image and the README, with the live harness
// (tools/live/driver.mjs running a dev build in Chrome, the mini player open): plays a song,
// pauses partway through a line (caught half filled, word by word), then sets the window to each
// shape and takes its page (pipShot), into .live/brand/mini-<shape>.png,
// with the song's colours in .live/brand/mini.json. Afterwards it puts back the song that was
// playing (at its place), the settings and the window's size: the harness's Chrome is someone's.
//   node tools/brand/capture-mini.mjs "<song artist>[|<another>…]" <seconds> ['<settings json>'] [how far filled, 0-1]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, '.live/brand');
const [query, seconds = '30', settingsJson = '{"mode":"romanized","twoLines":true,"allLines":false,"wordSweep":true}', pauseAfter = '0.45'] = process.argv.slice(2);
// The shapes: [name, width, height] of the page inside the window.
const SHAPES = [['wide', 640, 250], ['tall', 340, 440], ['strip', 460, 96]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function drv(cmd, args = {}) {
  const res = await fetch('http://127.0.0.1:9444/', { method: 'POST', body: JSON.stringify({ cmd, ...args }) });
  const d = await res.json();
  if (!d.ok) throw new Error(`${cmd}: ${d.error}`);
  return d.out;
}
const ev = async (js) => { const o = await drv('eval', { js }); try { return JSON.parse(o); } catch { return o; } };
const pip = async (js) => { const o = await drv('pipEval', { js }); try { return JSON.parse(o); } catch { return o; } };
async function waitFor(js, pred, ms = 20000, step = 500) {
  const end = Date.now() + ms; let v;
  while (Date.now() < end) { try { v = await ev(js); if (pred(v)) return v; } catch {} await sleep(step); }
  return v;
}
const BTN = `document.querySelector("[data-testid=control-button-playpause]").getAttribute("aria-label")`;
async function playPause() {
  const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=control-button-playpause]").getBoundingClientRect()))`);
  await drv('clickAt', at);
}
const LEN = `Number(document.querySelector("[data-testid=playback-progressbar] input[type=range]").getAttribute("max"))/1000`;
const POS = `parseFloat(document.querySelector("[data-testid=playback-progressbar] [style*='--progress-bar-transform']").style.getPropertyValue("--progress-bar-transform"))/100*${LEN}`;
/** Seeks the song playing to s seconds by clicking the progress bar (a few tries). */
async function seek(s) {
  const len = await ev(LEN);
  const at = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width*${s / len}),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=playback-progressbar]").getBoundingClientRect()))`);
  for (let i = 0; i < 4; i++) {
    await drv('clickAt', at);
    await sleep(900);
    if (Math.abs((await ev(POS)) - s) < 1.5) return;
  }
}

// What to put back.
const before = {
  id: await ev(`Promise.resolve(__skDev.state()).then(s=>s.playing&&s.playing.id)`),
  at: await ev(POS),
  playing: (await ev(BTN)) === 'Pause',
  settings: await ev(`__skDev.settings().then(s=>JSON.stringify(s))`),
  size: await pip('[innerWidth, innerHeight]').catch(() => null),
};
const openWindow = async () => { if (!(await drv('pipEval', { js: '1' }).catch(() => null))) { await drv('combo', { keys: ['Alt', 'Shift', 'KeyM'] }); await sleep(1500); } };
console.error('putting back afterwards:', JSON.stringify({ ...before, settings: '…' }));

try {
  await ev(`__skDev.settings(${settingsJson}).then(()=>1)`);
  // The first of the songs (| between them) whose lines have word times.
  let song = null;
  for (const q of query.split('|')) {
    await ev(`(location.assign("https://open.spotify.com/search/"+encodeURIComponent(${JSON.stringify(q)})+"/tracks"),1)`);
    await sleep(2500);
    await waitFor(`!!document.querySelector("[data-testid=tracklist-row]")`, (v) => v === true);
    await sleep(500);
    await ev(`(()=>{const r=document.querySelector("[data-testid=tracklist-row]"); r.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})); return 1})()`);
    await sleep(2500);
    const words = await waitFor(`Promise.resolve(__skDev.state()).then(s=>{const k=s.kinds[s.playing.id]; return k&&k.words ? k.words.filter(w=>w&&w.length).length : 0})`, (v) => v > 10, 15000);
    console.error(q, 'lines with word times:', words);
    if (words > 10) { song = q; break; }
  }
  if (!song) throw new Error('none of these songs has word times');
  await openWindow();
  if ((await ev(BTN)) !== 'Play') await playPause();
  await sleep(600);
  await drv('pipSize', { width: SHAPES[0][1], height: SHAPES[0][2] });
  await seek(Number(seconds));
  await waitFor(`document.querySelectorAll("[data-sk-wait]").length`, (v) => v === 0, 20000);
  await sleep(800);
  await playPause();
  // Pause when the window's sung line is about `target` filled (its first part's lit letters; a
  // line of a dozen letters or more, so the fill shows).
  const target = Number(pauseAfter);
  const got = await pip(`new Promise(res=>{ const t0=performance.now(); const tick=()=>{ const p=document.querySelector(".line.cur [data-part]"); const v=p&&p.dataset.part.length>12?p.children[0].textContent.length/p.dataset.part.length:0; if(v>=${target} && v<${target}+0.15) return res(v); if(performance.now()-t0>25000) return res(-1); requestAnimationFrame(tick); }; tick(); })`);
  await playPause();
  console.error('paused with the line filled', got);
  if (got < 0) throw new Error('no line was caught half filled: does this song have word times? (__skDev.state().kinds[id].words)');
  await sleep(1200);
  const colours = await pip(`JSON.stringify({ ground: getComputedStyle(document.querySelector(".mp")).getPropertyValue("--ground").trim(), mark: getComputedStyle(document.querySelector(".mp")).getPropertyValue("--mark").trim(), line: document.querySelector(".line.cur")?.textContent ?? null })`);
  mkdirSync(OUT, { recursive: true });
  // No album cover in the store's images (as capture.mjs): the cover becomes a plain square of the
  // same size, as the window shows while a cover loads. Taken off again below.
  await pip(`(document.head.insertAdjacentHTML("beforeend", '<style id="sk-brand">.art{filter:brightness(0) opacity(.22)}</style>'), 1)`);
  for (const [name, w, h] of SHAPES) {
    await drv('pipSize', { width: w, height: h });
    await sleep(1200);
    // The window's own page, never a region of the screen (a region can miss the window and take
    // whatever is beside it: someone's desktop). The template draws the window's frame.
    const r = await drv('pipShot', { file: join(OUT, `mini-${name}.png`) });
    console.log(name, JSON.stringify(r));
  }
  await pip(`(document.getElementById("sk-brand")?.remove(), 1)`);
  writeFileSync(join(OUT, 'mini.json'), JSON.stringify({ song, ...colours }, null, 1));
  console.log(JSON.stringify(colours));
} finally {
  if (before.size) await drv('pipSize', { width: before.size[0], height: before.size[1] }).catch((e) => console.error(e.message));
  await ev(`__skDev.settings(${JSON.stringify(before.settings)}).then(()=>1)`).catch((e) => console.error(e.message));
  if (before.id) {
    await ev(`(location.assign("https://open.spotify.com/track/${before.id}"),1)`);
    await sleep(4000);
    await waitFor(`Promise.resolve(__skDev.state()).then(s=>s.playing&&s.playing.id)`, (v) => v === before.id, 15000);
    await seek(before.at);
    const playingNow = (await ev(BTN)) === 'Pause';
    if (playingNow !== before.playing) await playPause();
  }
  // The track page reloads Spotify, which closes the window: open it again if it was open.
  if (before.size) { await openWindow(); await drv('pipSize', { width: before.size[0], height: before.size[1] }).catch(() => {}); }
}
