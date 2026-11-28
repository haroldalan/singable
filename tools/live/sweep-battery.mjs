// Word-by-word battery for the live harness (driver.mjs, Chrome or Firefox): per song, word
// timing and credit, one line lit per frame, the sweep against the audio, lines lit ahead of
// their first word, pause, mode switch, reopening, resume, seek, Word by word off and on, a
// reload; then a track change. Frames next to page stalls (a throttled test window) are left out.
//   node tools/live/sweep-battery.mjs ["song artist" ...]   (TRACK_CHANGE=0 to skip the last)
const SONGS = process.argv.slice(2).length ? process.argv.slice(2) : [
  'How You Like That BLACKPINK',
  '怪物 YOASOBI',
  'Espresso Sabrina Carpenter',
  'Die With A Smile Lady Gaga',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function drv(cmd, args = {}) {
  const res = await fetch('http://127.0.0.1:9444/', { method: 'POST', body: JSON.stringify({ cmd, ...args }) });
  const d = await res.json();
  if (!d.ok) throw new Error(`${cmd}: ${d.error}`);
  return d.out;
}
const ev = async (js) => { const o = await drv('eval', { js }); try { return JSON.parse(o); } catch { return o; } };
const results = [];
const check = (song, name, ok, detail = '') => { results.push({ song, name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${song.slice(0, 24).padEnd(24)} ${name}${detail ? '  — ' + detail : ''}`); };

const INSTALL = `(()=>{ if(!window.__bt){ const P=HTMLMediaElement.prototype; const orig=P.play; P.play=function(){ window.__btMedia=this; return orig.apply(this,arguments) }; window.__bt=1; } return 1 })()`;
const STATE = `Promise.resolve(__skDev.state()).then(s=>{ const k=s.playing && s.kinds[s.playing.id]; return JSON.stringify({ id:s.playing&&s.playing.id, name:s.playing&&s.playing.name, kind:k&&k.kind, source:k&&k.source, lines:k&&k.lines, times:k&&k.times, firstWord:k&&k.words? k.words.map(w=>w[0]?w[0].startMs:null):null, timed:k&&k.words? k.words.filter(w=>w.length).length:0, clock:s.sweep.pause.clock, playing:s.sweep.pause.playing, open:s.lyricsViewOpen }) })`;
const BTN = `document.querySelector("[data-testid=control-button-playpause]").getAttribute("aria-label")`;
const PLAYPAUSE = `(document.querySelector("[data-testid=control-button-playpause]").click(), 1)`;
const OPEN_LYRICS = `(()=>{const b=document.querySelector("[data-testid=lyrics-button]"); if(b && b.getAttribute("data-active")!=="true") b.click(); return 1})()`;
const CLOSE_LYRICS = `(()=>{const b=document.querySelector("[data-testid=lyrics-button]"); if(b && b.getAttribute("data-active")==="true") b.click(); return 1})()`;
const FOOTER = `(()=>{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); for(let n=w.nextNode();n;n=w.nextNode()) if(/provided by/i.test(n.data)) return n.parentElement.innerText; return ""})()`;
const SWEPT = `(()=>{const sw=document.querySelector("[data-sk-sweep]"); if(!sw) return JSON.stringify(null); return JSON.stringify({start:Number(sw.dataset.skSweepStart), p:Number(getComputedStyle(sw).getPropertyValue("--sk-p")), held:sw.hasAttribute("data-sk-paused"), slots:sw.getAttribute("data-sk-sweep"), text:(sw.textContent||"").slice(0,30)})})()`;
const LIT_COUNT = `document.querySelectorAll("[data-sk-lit]").length`;

/** Samples after each paint for `ms`: the lit line, the swept line, its error against the audio. */
const WATCH = (ms) => `new Promise(res=>{ const HAS=/[\\p{L}\\p{N}]/u; const t0=performance.now(); const rows=[]; let env=[]; const truth=(m)=>{ const now=performance.now(); const ct=m.currentTime*1000; const last=env[env.length-1]; if(m.paused || (last && (ct<last.ct-5 || ct-last.ct-(now-last.t)>300))) env=[]; if(!last || ct!==last.ct) env.push({ct,t:now}); env=env.filter(r=>now-r.t<2000); return Math.max(...env.map(r=>r.ct+(now-r.t))); }; const tick=()=>{ setTimeout(()=>{ const all=[...document.querySelectorAll("[data-testid=lyrics-line]")]; const worded=all.filter(e=>HAS.test(e.textContent||"")); const coming=worded.length?worded[worded.length-1].className:null; let s=worded.length-1; while(s>=0 && worded[s].className===coming) s--; const looksNow=worded.filter((e,i)=> e.getAttribute("data-sk-lit")==="now" || (i===s && !e.hasAttribute("data-sk-lit"))); const sw=document.querySelector("[data-sk-sweep]"); const m=window.__btMedia; let err=null; if(sw && m && !sw.hasAttribute("data-sk-paused")){ const a=sw.getAnimations().find(x=>x.animationName==="sk-sweep"); if(a){ const delay=Number(a.effect.getTiming().delay)||0; const dur=Number(a.effect.getTiming().duration); const want=truth(m)-Number(sw.dataset.skSweepStart)+130; const active=Number(a.currentTime)-delay; if(want>0 && want<dur) err=Math.round(active-want); } } const shown=all.filter(e=>(e.textContent||"").trim()); const brk = looksNow.length===0; rows.push({w:Math.round(performance.now()-t0), dbg: all.map((e,i)=> (e.getAttribute("data-sk-lit")? i+e.getAttribute("data-sk-lit").slice(0,2):"") + (looksNow.includes(e)? i+"*":"")).filter(Boolean).join(" ").slice(0,90), brk, a:m?Math.round(m.currentTime*1000):null, lit: looksNow.length===1? (looksNow[0].textContent||""):null, nLit: looksNow.length, sw: sw? (sw.textContent||""):null, swIsLit: !!sw && looksNow.includes(sw), err}); },0); if(performance.now()-t0<${ms}) requestAnimationFrame(tick); else setTimeout(()=>res(JSON.stringify(rows)),50); }; requestAnimationFrame(tick); })`;

async function waitFor(js, pred, ms = 15000, step = 500) {
  const end = Date.now() + ms;
  let v;
  while (Date.now() < end) { try { v = await ev(js); if (pred(v)) return v; } catch { /* navigating */ } await sleep(step); }
  return v;
}
async function seekTo(frac) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await ev(`JSON.stringify((r=>({x:Math.round(r.left+r.width*${frac}),y:Math.round(r.top+r.height/2)}))(document.querySelector("[data-testid=playback-progressbar]").getBoundingClientRect()))`);
    await drv('clickAt', r);
    await sleep(900);
    const max = Number(await ev(`document.querySelector("[data-testid=playback-progressbar] input[type=range]")?.getAttribute("max")`));
    const st = await ev(STATE);
    const at = st?.clock;
    if (Number.isFinite(max) && max > 0 && at != null && Math.abs(at / max - frac) < 0.05) return;
    console.log(`      (seek to ${frac} landed at ${at != null && max ? (at / max).toFixed(2) : '?'}, again)`);
  }
}
async function setPlaying(on) {
  const label = await ev(BTN);
  const playing = label !== 'Play';
  if (playing !== on) await ev(PLAYPAUSE);
  await sleep(700);
}
const norm = (t) => (t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

async function playSong(q) {
  await ev(`(location.assign("https://open.spotify.com/search/"+encodeURIComponent(${JSON.stringify(q)})+"/tracks"),1)`);
  await sleep(2500);
  await waitFor(`!!document.querySelector("[data-testid=tracklist-row]")`, (v) => v === true, 20000);
  await sleep(500);
  await ev(INSTALL);
  const title = await ev(`(()=>{const r=document.querySelector("[data-testid=tracklist-row]"); r.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})); return (r.innerText.split("\\n")[1]||"").trim()})()`);
  await sleep(2500);
  await ev(OPEN_LYRICS);
  // The song asked for, its lyrics in.
  return waitFor(STATE, (s) => s?.name === title && s?.times?.length, 15000);
}

async function testSong(q) {
  let st = await playSong(q);
  // Word timing arrives after the lyrics (Unison can take a few seconds).
  st = await waitFor(STATE, (v) => v?.timed > 0, 8000, 500);
  const song = st?.name ?? q;
  if (!st?.times) { check(song, 'synced lyrics shown', false, JSON.stringify(st)?.slice(0, 120)); return; }
  const clock0 = await waitFor(STATE, (v) => v?.clock != null, 4000, 400);
  check(song, 'audio clock from a fresh-page start', clock0?.clock != null, `clock ${clock0?.clock}`);
  const footer = await ev(FOOTER);
  const timed = st.timed > 0;
  check(song, timed ? `word timing on ${st.timed}/${st.lines.length} lines` : 'no word timing (expected for this song?)', true);
  // Unison is credited only under its own lyrics, never for timing laid onto others.
  check(song, 'no timing credit in the footer', !/word timing from/i.test(footer), footer);

  if (timed) {
    const pl = await ev(`Promise.resolve(__skDev.state()).then(s=>JSON.stringify(s.sweep.lit))`);
    const placeCheck = await ev(`(()=>{ const lines=${JSON.stringify(st.lines)}; const N=t=>(t||"").normalize("NFC").replace(/\\s+/g," ").trim(); const groups=new Map(); for(const e of document.querySelectorAll("[data-testid=lyrics-line]")){ const p=e.parentElement; groups.set(p,(groups.get(p)||[]).concat(e)); } const els=[...groups.values()].sort((a,b)=>b.length-a.length)[0]||[]; const keys=lines.map(N); let kk=0; const place=els.map(el=>{ const own=N(el.textContent); if(!own) return null; for(let j=kk;j<Math.min(keys.length,kk+4);j++){ if(keys[j]===own){ kk=j+1; return j } } return null }); return JSON.stringify({dom:els.length, missing: keys.map((t,j)=>place.includes(j)||!t?null:j).filter(x=>x!=null), domUnplaced: els.map((e,i)=>place[i]==null && N(e.textContent) && N(e.textContent)!=="♪" ? i:null).filter(x=>x!=null)}) })()`);
    check(song, 'every line on screen placed in the lyrics', placeCheck.missing.length === 0 && placeCheck.domUnplaced.length === 0, JSON.stringify(placeCheck));
  }
  await seekTo(0.35);
  await setPlaying(false);
  await setPlaying(true); // a play() call: the probe has the media element
  await sleep(800);
  const rows = (await ev(WATCH(9000)));
  // Frames next to a stall (the page not drawn for > 0.3 s: the test browser throttled) are left out.
  const stallAt = new Set();
  rows.forEach((r, i) => { if (i && r.w - rows[i - 1].w > 300) for (let k = Math.max(0, i - 2); k <= Math.min(rows.length - 1, i + 30); k++) stallAt.add(k); });
  if (stallAt.size) console.log(`      (${stallAt.size} frames around page stalls left out)`);
  const played = rows.filter((r, i) => r.a != null && !stallAt.has(i));
  if (!timed) {
    check(song, 'no sweep, no lit overrides', !rows.some((r) => r.sw) && (await ev(LIT_COUNT)) === 0);
    return;
  }
  // One line lit at a time; the swept line is the lit one; no paint without the sweep on the lit line.
  const offFrames = played.filter((r) => r.nLit !== 1 && !r.brk);
  check(song, 'exactly one line lit in every frame (none in a break)', offFrames.length === 0, `${offFrames.length} of ${played.length} frames`);
  const litFrames = played.filter((r) => r.lit);
  const linesBySweep = new Set(); let missing = 0, missRun = 0, maxMiss = 0;
  for (const r of litFrames) { if (r.sw) linesBySweep.add(r.sw); if (!r.sw || !r.swIsLit) { missing++; missRun++; maxMiss = Math.max(maxMiss, missRun); } else missRun = 0; }
  // A lit line without word times has no sweep: count only lines that got one at some point.
  const sweptLits = litFrames.filter((r) => linesBySweep.has(r.lit));
  const holes = sweptLits.filter((r) => !r.sw || !r.swIsLit).length;
  if (holes) played.forEach((r, i) => { if (r.lit && linesBySweep.has(r.lit) && (!r.sw || !r.swIsLit)) for (const x of played.slice(Math.max(0, i - 2), i + 3)) console.log(`      ${x.a} lit=${x.nLit} sw=${x.sw ? (x.swIsLit ? 'on lit' : 'ELSEWHERE') : 'none'} [${x.dbg}]`); });
  check(song, 'swept line is the lit line, no frame without it', holes === 0, `${holes} frames of ${sweptLits.length}, longest run ${maxMiss}`);
  const errs = played.map((r) => r.err).filter((e) => e != null).map(Math.abs).sort((a, b) => a - b);
  const qq = (p) => errs[Math.floor(p * (errs.length - 1))];
  check(song, 'sweep within 60 ms of the audio (p90)', errs.length > 20 && qq(0.9) <= 60, `n ${errs.length}, p50 ${qq(0.5)} p90 ${qq(0.9)} max ${errs[errs.length - 1]}`);
  // Lead at each line change: when the lit line changed vs that line's first word.
  const leads = [];
  for (let i = 1; i < played.length; i++) {
    if (played[i].lit && played[i].lit !== played[i - 1].lit && played[i].w - played[i - 1].w < 100) {
      // The line with that text whose start is nearest (repeated lines).
      let j = -1;
      st.lines.forEach((l, k) => { if (norm(l) === norm(played[i].lit) && (j < 0 || Math.abs((st.firstWord[k] ?? st.times[k]) - played[i].a) < Math.abs((st.firstWord[j] ?? st.times[j]) - played[i].a))) j = k; });
      if (j >= 0 && st.firstWord[j] == null) continue; // a line without word times: lit by Spotify's time
      if (j >= 0) {
        const lead = (st.firstWord[j] ?? st.times[j]) - played[i].a;
        leads.push(lead);
        if (lead < 60 || lead > 220) console.log(`      line ${j} lit at ${played[i].a}, first word ${st.firstWord[j]}, line time ${st.times[j]}, prev line ${j - 1} first word ${st.firstWord[j - 1]} time ${st.times[j - 1]}, timed ${st.firstWord[j] != null}`);
      }
    }
  }
  check(song, 'lines lit 0.1-0.2 s before their first word', leads.length > 0 && leads.every((l) => l >= 60 && l <= 220), `leads ${leads.join(', ')} ms`);

  // Pause: held at once, frozen; resume: runs, no jump back.
  await ev(PLAYPAUSE);
  await sleep(500);
  const p1 = (await ev(SWEPT));
  await sleep(1000);
  const p2 = (await ev(SWEPT));
  check(song, 'pause holds the fill at once', !!p1 && p1.held && p2 && Math.abs(p1.p - p2.p) < 0.005, JSON.stringify([p1?.p, p2?.p, p1?.held]));
  // Mode switch mid-line (paused): masks re-measured, progress kept.
  await ev(`__skDev.settings({mode:"original"}).then(()=>1)`);
  await sleep(900);
  const pm = (await ev(SWEPT));
  await ev(`__skDev.settings({mode:"translated"}).then(()=>1)`);
  await sleep(900);
  const pt = (await ev(SWEPT));
  check(song, 'mode switch keeps the line and its progress', !!pm && !!pt && pm.start === p2.start && pt.start === p2.start && Math.abs(pt.p - p2.p) < 0.02, JSON.stringify({ original: pm?.slots, translated: pt?.slots, p: [p2?.p, pm?.p, pt?.p] }));
  // Close and reopen the lyrics while paused: same point.
  await ev(CLOSE_LYRICS); await sleep(1200); await ev(OPEN_LYRICS); await sleep(2000);
  const pr = (await ev(SWEPT));
  check(song, 'reopened while paused: same point, held', !!pr && pr.held && Math.abs(pr.p - p2.p) < 0.02, JSON.stringify([p2?.p, pr?.p, pr?.held]));
  // Resume: running, monotonic (no jump back) over 1.5 s unless the line changed.
  await ev(PLAYPAUSE);
  const seq = [];
  for (let i = 0; i < 8; i++) { await sleep(200); seq.push((await ev(SWEPT))); }
  const same = seq.filter((x) => x && x.start === seq[0]?.start);
  const mono = same.every((x, i) => i === 0 || x.p >= same[i - 1].p - 0.005);
  check(song, 'resume runs on, no jump back', !!seq[0] && !seq[seq.length - 1]?.held && mono, same.map((x) => x.p.toFixed(2)).join(' '));
  // Seek while playing: the lit line follows.
  await seekTo(0.6);
  await sleep(1500);
  const afterSeek = (await ev(WATCH(1500)));
  const bad = afterSeek.filter((r) => r.a != null && r.nLit !== 1 && !r.brk).length;
  if (bad) { let prev = ''; for (const r of afterSeek) { const k = `${r.nLit}|${r.dbg}`; if (k !== prev) { console.log(`      ${r.a} lit=${r.nLit} ${r.sw ? 'swept' : ''} [${r.dbg}]`); prev = k; } } }
  check(song, 'after a seek: one line lit, swept', bad === 0 && afterSeek.some((r) => r.sw && r.swIsLit), `${bad} bad frames`);
  // Word by word off: no sweep, no overrides, no credit; on again: back.
  await ev(`__skDev.settings({wordSweep:false}).then(()=>1)`);
  await sleep(1200);
  const off = { sw: (await ev(SWEPT)), lit: await ev(LIT_COUNT), footer: await ev(FOOTER) };
  check(song, 'Word by word off: nothing of it left', !off.sw && off.lit === 0 && !/word timing/.test(off.footer), JSON.stringify(off).slice(0, 140));
  await ev(`__skDev.settings({wordSweep:true}).then(()=>1)`);
  const on = await waitFor(SWEPT, (v) => !!v, 8000, 300);
  check(song, 'Word by word on again: sweeping', !!on, JSON.stringify(on)?.slice(0, 80));
  // Reload while paused: no sweep before play (no clock), sweep after.
  await setPlaying(false);
  await ev(`(location.reload(),1)`);
  await sleep(9000);
  await ev(OPEN_LYRICS);
  await sleep(4000);
  const beforePlay = (await ev(SWEPT));
  await ev(PLAYPAUSE);
  await waitFor(BTN, (v) => v !== 'Play', 5000, 300);
  const afterPlay = await waitFor(SWEPT, (v) => !!v, 8000, 300);
  check(song, 'after a reload: no sweep until played, then sweeping', !beforePlay && !!afterPlay, JSON.stringify([beforePlay, afterPlay?.p]));
  await setPlaying(false);
}

await ev(`__skDev.settings({mode:"translated", allLines:true, wordSweep:true}).then(()=>1)`);
await ev(`__skDev.unisonOnly(false)`).catch(() => {});
for (const q of SONGS) {
  try { await testSong(q); } catch (e) { check(q, 'ran', false, String(e).slice(0, 200)); }
}
// Track change while playing: the clock follows the next song, and nothing of the last stays.
if (process.env.TRACK_CHANGE !== '0') {
  try {
    await playSong('How You Like That BLACKPINK');
    await sleep(3000);
    const before = await ev(STATE);
    await ev(`(document.querySelector("[data-testid=control-button-skip-forward]").click(),1)`);
    const after = await waitFor(STATE, (v) => v?.id && v.id !== before.id && v.clock != null, 10000, 500);
    check('next track', 'clock follows the next song', after?.id !== before.id && after?.clock != null, `${before?.name} -> ${after?.name}, clock ${after?.clock}`);
    await sleep(2500);
    const sw = await ev(SWEPT);
    const fresh = await ev(STATE);
    const belongs = !sw || (fresh.lines ?? []).some((l) => norm(l) === norm(sw.text) || norm(l).startsWith(norm(sw.text)));
    check('next track', "no sweep left from the last song", belongs, JSON.stringify({ sw: sw?.text, timed: fresh.timed }));
    await setPlaying(false);
  } catch (e) { check('next track', 'ran', false, String(e).slice(0, 200)); }
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
