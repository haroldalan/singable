// Word by word in a release build (no dev kit): read from the page alone. Plays a song, then
// checks the timing credit, the sweep on the lit line in every frame, its error against the
// audio, and that a pause holds it.   node tools/live/sweep-release-check.mjs ["song artist"]
const q = process.argv[2] ?? 'How You Like That BLACKPINK';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function drv(cmd, args = {}) {
  const res = await fetch('http://127.0.0.1:9444/', { method: 'POST', body: JSON.stringify({ cmd, ...args }) });
  const d = await res.json();
  if (!d.ok) throw new Error(`${cmd}: ${d.error}`);
  return d.out;
}
const ev = async (js) => { const o = await drv('eval', { js }); try { return JSON.parse(o); } catch { return o; } };
async function waitFor(js, pred, ms = 15000, step = 500) {
  const end = Date.now() + ms; let v;
  while (Date.now() < end) { try { v = await ev(js); if (pred(v)) return v; } catch {} await sleep(step); }
  return v;
}
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

check('no dev kit in this build', (await ev('typeof window.__skDev')) === 'undefined');
await ev(`(location.assign("https://open.spotify.com/search/"+encodeURIComponent(${JSON.stringify(q)})+"/tracks"),1)`);
await sleep(2500);
await waitFor(`!!document.querySelector("[data-testid=tracklist-row]")`, (v) => v === true, 20000);
await sleep(500);
await ev(`(()=>{ const P=HTMLMediaElement.prototype; const orig=P.play; P.play=function(){ window.__rcMedia=this; return orig.apply(this,arguments) }; return 1 })()`);
await ev(`(()=>{const r=document.querySelector("[data-testid=tracklist-row]"); r.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})); return 1})()`);
await sleep(2500);
await ev(`(()=>{const b=document.querySelector("[data-testid=lyrics-button]"); if(b && b.getAttribute("data-active")!=="true") b.click(); return 1})()`);
const swept = await waitFor(`!!document.querySelector("[data-sk-sweep]")`, (v) => v === true, 20000, 400);
check('a line is swept', swept === true);
const footer = await ev(`(()=>{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); for(let n=w.nextNode();n;n=w.nextNode()) if(/provided by/i.test(n.data)) return n.parentElement.innerText; return ""})()`);
check('word timing credited in the footer', /word timing from Unison/.test(footer), footer);
// The probe's own media element (for the true time): pause and play so it is caught.
await ev(`(document.querySelector("[data-testid=control-button-playpause]").click(),1)`);
await sleep(600);
await ev(`(document.querySelector("[data-testid=control-button-playpause]").click(),1)`);
await sleep(1200);
const rows = await ev(`new Promise(res=>{ const rows=[]; const t0=performance.now(); const tick=()=>{ setTimeout(()=>{ const all=[...document.querySelectorAll("[data-testid=lyrics-line]")]; const lit=all.filter(e=>e.getAttribute("data-sk-lit")==="now"); const sw=document.querySelector("[data-sk-sweep]"); const m=window.__rcMedia; let err=null; if(sw && m && !sw.hasAttribute("data-sk-paused")){ const a=sw.getAnimations().find(x=>x.animationName==="sk-sweep"); if(a){ const tm=a.effect.getTiming(); const want=m.currentTime*1000-Number(sw.dataset.skSweepStart)+130; const active=Number(a.currentTime)-(Number(tm.delay)||0); if(want>0 && want<Number(tm.duration)) err=Math.round(active-want); } } rows.push({nLit:lit.length, swOnLit: !!sw && lit.includes(sw), lit: lit.length===1, err}); },0); if(performance.now()-t0<10000) requestAnimationFrame(tick); else setTimeout(()=>res(JSON.stringify(rows)),50); }; requestAnimationFrame(tick); })`);
check('never two lines lit', rows.every((r) => r.nLit <= 1), `${rows.filter((r) => r.nLit > 1).length} of ${rows.length} frames`);
const errs = rows.map((r) => r.err).filter((e) => e != null).map(Math.abs).sort((a, b) => a - b);
const p = (x) => errs[Math.floor(x * (errs.length - 1))];
check('sweep within 60 ms of the audio (p90)', errs.length > 50 && p(0.9) <= 60, `n ${errs.length}, p50 ${p(0.5)} p90 ${p(0.9)} max ${errs[errs.length - 1]}`);
await ev(`(document.querySelector("[data-testid=control-button-playpause]").click(),1)`);
await sleep(600);
const held = await ev(`(()=>{const sw=document.querySelector("[data-sk-sweep]"); return JSON.stringify(sw? {held: sw.hasAttribute("data-sk-paused"), p: Number(getComputedStyle(sw).getPropertyValue("--sk-p"))}:null)})()`);
await sleep(1000);
const held2 = await ev(`(()=>{const sw=document.querySelector("[data-sk-sweep]"); return JSON.stringify(sw? {p: Number(getComputedStyle(sw).getPropertyValue("--sk-p"))}:null)})()`);
check('pause holds the fill', !!held?.held && Math.abs(held.p - (held2?.p ?? -1)) < 0.005, JSON.stringify([held, held2]));
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
