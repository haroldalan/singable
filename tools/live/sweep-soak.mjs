// Plays one song start to end in the live harness and checks every painted frame: two lines lit,
// the sweep missing from the lit line, a romanized or translated line missing, errors, passes a second.
//   node tools/live/sweep-soak.mjs "song artist" [seconds]   (NO_DECO=1: don't count missing sub-lines, for Original alone)
const q = process.argv[2] ?? '怪物 YOASOBI';
const secs = Number(process.argv[3] ?? 215);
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
await ev(`(location.assign("https://open.spotify.com/search/"+encodeURIComponent(${JSON.stringify(q)})+"/tracks"),1)`);
await sleep(2500);
await waitFor(`!!document.querySelector("[data-testid=tracklist-row]")`, (v) => v === true, 20000);
await sleep(500);
await ev(`(()=>{const r=document.querySelector("[data-testid=tracklist-row]"); r.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})); return 1})()`);
await sleep(2500);
await ev(`(()=>{const b=document.querySelector("[data-testid=lyrics-button]"); if(b && b.getAttribute("data-active")!=="true") b.click(); return 1})()`);
await sleep(1500);
const r0 = await ev(`Promise.resolve(__skDev.state()).then(s=>JSON.stringify({renders:s.sweep.renders, name:s.playing.name}))`);
await ev(`(()=>{ window.__S={frames:0, twoLit:0, gapOnLit:0, undecorated:0, maxFrameGap:0, errors:0}; const HAS=/[\\p{L}\\p{N}]/u; let lastT=performance.now(); let prevSw=null; window.addEventListener("error",()=>window.__S.errors++); const t0=performance.now(); const tick=()=>{ setTimeout(()=>{ const S=window.__S; const now=performance.now(); S.maxFrameGap=Math.max(S.maxFrameGap, now-lastT); lastT=now; S.frames++; const all=[...document.querySelectorAll("[data-testid=lyrics-line]")]; const lit=all.filter(e=>e.getAttribute("data-sk-lit")==="now"); if(lit.length>1) S.twoLit++; const sw=document.querySelector("[data-sk-sweep]"); if(lit.length===1 && prevSw && prevSw===lit[0] && !sw) S.gapOnLit++; prevSw=sw; const nonLatin=all.filter(e=>/[^\\x00-\\u024f\\s\\p{P}]/u.test(e.textContent||"") && HAS.test(e.textContent||"")); if (${process.env.NO_DECO === '1' ? 'true' : 'false'}) {} else S.undecorated += nonLatin.some(e=>!e.hasAttribute("data-sk-a") && !e.hasAttribute("data-sk-b") && !e.hasAttribute("data-sk-wait")) ? 1 : 0; },0); if(performance.now()-t0<${secs * 1000}) requestAnimationFrame(tick); }; requestAnimationFrame(tick); return 1 })()`);
await sleep(secs * 1000 + 1000);
const res = await ev(`JSON.stringify(window.__S)`);
const r1 = await ev(`Promise.resolve(__skDev.state()).then(s=>JSON.stringify({renders:s.sweep.renders, name:s.playing.name}))`);
const logs = await drv('logs', { match: 'spotify-karaoke' }).catch((e) => String(e));
console.log(JSON.stringify({ song: r0.name, endedOn: r1.name, ...res, rendersPerSec: ((r1.renders - r0.renders) / secs).toFixed(2), maxFrameGap: Math.round(res.maxFrameGap) }));
console.log('extension console lines:', typeof logs === 'string' ? logs.slice(0, 600) : JSON.stringify(logs).slice(0, 600));
