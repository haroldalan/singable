// Dev kit: experiments for a mini player of our own (a Document Picture-in-Picture window),
// run from the content script, where the real one would live. Nothing here reaches a release
// build (main.ts loads it only in the dev kit).
//
//   __skDev.pipLab({ do: 'arm', width, height, preferInitial })  a test button on the page; a real
//                                                               click on it, or Alt+Shift+M on the
//                                                               page, opens the window
//   __skDev.pipLab({ do: 'result' })    what happened: opened or why not, sizes, frame rates in the
//                                       window and the page, the audio clock moving
//   __skDev.pipLab({ do: 'resize', width, height })   asks the open window to change size
//   __skDev.pipLab({ do: 'click', testid })           clicks one of Spotify's controls from the
//                                                     window's side (as its buttons would)
//   __skDev.pipLab({ do: 'auto' })     asks Chrome to open it by itself on a tab switch (Media
//                                       Session 'enterpictureinpicture'); 'result' counts the calls
//   __skDev.pipLab({ do: 'look' })     copies Spotify's styles into the window and says what it
//                                       can use (font, colour variables)
//   __skDev.pipLab({ do: 'close' })

type Dpip = EventTarget & { window: Window | null; requestWindow(o?: { width?: number; height?: number; preferInitialWindowPlacement?: boolean; disallowReturnToOpener?: boolean }): Promise<Window> };

interface Lab {
  armed?: { width?: number; height?: number; preferInitial?: boolean };
  opened?: { ok: boolean; error?: string; asked?: unknown; got?: { w: number; h: number }; at?: number };
  win?: Window | null;
  autoCalls?: number;
}

const BUTTON_ID = 'sk-pip-lab';

/** Frames counted in a window by requestAnimationFrame, kept for the last few seconds. */
function frameCounter(w: Window) {
  const stamps: number[] = [];
  let stop = false;
  const tick = (t: number) => {
    if (stop) return;
    stamps.push(t);
    while (stamps.length && t - stamps[0]! > 3000) stamps.shift();
    w.requestAnimationFrame(tick);
  };
  w.requestAnimationFrame(tick);
  return {
    /** Frames a second over the last 2 s, and the longest gap between two frames (ms). */
    rate(now = w.performance.now()) {
      const recent = stamps.filter((s) => now - s <= 2000);
      let gap = 0;
      for (let i = 1; i < recent.length; i++) gap = Math.max(gap, recent[i]! - recent[i - 1]!);
      return { fps: Math.round(recent.length / 2), longestGapMs: Math.round(gap), sinceLastMs: stamps.length ? Math.round(now - stamps[stamps.length - 1]!) : null };
    },
    stop: () => { stop = true; },
  };
}

/** Spotify's playing media element: its clock is what our sweep follows. */
const media = () => [...document.querySelectorAll<HTMLMediaElement>('video, audio')].find((m) => !m.paused) ?? document.querySelector<HTMLMediaElement>('video, audio');

export function pipLab() {
  const lab: Lab = {};
  const dpip = (window as unknown as { documentPictureInPicture?: Dpip }).documentPictureInPicture;
  // Measured only once armed, so dev builds aren't slowed by the lab until it is used: frames in
  // the page, timers in the content script (what our sweep's timers would get) and the hook's
  // clock messages (Spotify's audio time, sent from the page world), each over the last 10 s.
  let pageFrames: ReturnType<typeof frameCounter> | null = null;
  const ticks: number[] = [];
  const clocks: number[] = [];
  const measure = () => {
    if (pageFrames) return;
    pageFrames = frameCounter(window);
    setInterval(() => { ticks.push(Date.now()); while (ticks.length && Date.now() - ticks[0]! > 10_000) ticks.shift(); }, 100);
    window.addEventListener('message', (e) => {
      const d = e.data as { type?: unknown } | null;
      if (e.source !== window || !d || typeof d !== 'object' || d.type !== 'clock') return;
      clocks.push(Date.now());
      while (clocks.length && Date.now() - clocks[0]! > 10_000) clocks.shift();
    });
  };
  const perSecond = (xs: number[]) => Math.round((xs.filter((t) => Date.now() - t <= 10_000).length / 10) * 10) / 10;
  let winFrames: ReturnType<typeof frameCounter> | null = null;
  let clockLine: HTMLElement | null = null;
  let keyHandler: ((e: KeyboardEvent) => void) | null = null;

  const fill = (w: Window) => {
    const d = w.document;
    d.body.style.cssText = 'margin:0;background:#121212;color:#fff;font:600 18px/1.4 system-ui,sans-serif;';
    const box = d.createElement('div');
    box.style.cssText = 'padding:16px;';
    box.textContent = 'Singable mini player lab';
    clockLine = d.createElement('div');
    clockLine.style.cssText = 'font-weight:400;font-size:14px;opacity:.7;margin-top:8px;';
    box.append(clockLine);
    // Buttons that press Spotify's own (handlers in the content script, as ours would be).
    for (const [id, testid] of [['sk-pp', 'control-button-playpause'], ['sk-next', 'control-button-skip-forward']] as const) {
      const b = d.createElement('button');
      b.id = id;
      b.textContent = id === 'sk-pp' ? 'play/pause' : 'next';
      b.addEventListener('click', () => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`)?.click());
      box.append(b);
    }
    d.body.append(box);
    // The audio clock, drawn on each of the window's frames, as a sweep would be.
    const draw = () => {
      if (!lab.win || lab.win.closed) return;
      const m = media();
      if (clockLine) clockLine.textContent = m ? `audio ${m.currentTime.toFixed(2)} s${m.paused ? ' (paused)' : ''}` : 'no media element';
      w.requestAnimationFrame(draw);
    };
    w.requestAnimationFrame(draw);
  };

  const open = async () => {
    const a = lab.armed ?? {};
    if (!dpip) {
      lab.opened = { ok: false, error: 'no documentPictureInPicture in the content script' };
      return;
    }
    const asked = { ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {}), ...(a.preferInitial ? { preferInitialWindowPlacement: true } : {}) };
    try {
      const w = await dpip.requestWindow(asked);
      lab.win = w;
      lab.opened = { ok: true, asked, got: { w: w.innerWidth, h: w.innerHeight }, at: Date.now() };
      fill(w);
      winFrames = frameCounter(w);
      w.addEventListener('pagehide', () => { winFrames?.stop(); winFrames = null; lab.win = null; }, { once: true });
    } catch (e) {
      lab.opened = { ok: false, asked, error: String((e as Error)?.message || e) };
    }
  };

  return (args: unknown) => {
    const a = (args ?? {}) as { do?: string; width?: number; height?: number; preferInitial?: boolean; testid?: string };
    switch (a.do) {
      case 'arm': {
        measure();
        lab.armed = { width: a.width, height: a.height, preferInitial: a.preferInitial };
        lab.opened = undefined;
        document.getElementById(BUTTON_ID)?.remove();
        const b = document.createElement('button');
        b.id = BUTTON_ID;
        b.textContent = 'PiP lab';
        b.style.cssText = 'position:fixed;top:6px;left:45%;z-index:2147483647;padding:6px 10px;';
        b.addEventListener('click', () => void open());
        document.body.append(b);
        // A keyboard shortcut on Spotify's page (Alt+Shift+M) opens it too, if a key press counts as the click it needs.
        keyHandler && document.removeEventListener('keydown', keyHandler, true);
        keyHandler = (e: KeyboardEvent) => { if (e.altKey && e.shiftKey && e.code === 'KeyM') { e.preventDefault(); void open(); } };
        document.addEventListener('keydown', keyHandler, true);
        return { armed: lab.armed, api: !!dpip };
      }
      case 'result': {
        const m = media();
        const w = lab.win && !lab.win.closed ? lab.win : null;
        return {
          api: !!dpip,
          opened: lab.opened ?? null,
          open: !!w,
          size: w ? { w: w.innerWidth, h: w.innerHeight, outerW: w.outerWidth, outerH: w.outerHeight } : null,
          pageVisible: document.visibilityState,
          frames: { window: winFrames?.rate() ?? null, page: pageFrames?.rate() ?? null },
          timersPerS: perSecond(ticks),
          clockMsgsPerS: perSecond(clocks),
          audio: m ? { t: Math.round(m.currentTime * 100) / 100, paused: m.paused } : null,
          autoCalls: lab.autoCalls ?? 0,
        };
      }
      case 'resize': {
        const w = lab.win;
        if (!w || w.closed) return { error: 'no window open' };
        try {
          w.resizeTo(a.width ?? 320, a.height ?? 160);
        } catch (e) {
          return { error: String((e as Error)?.message || e) };
        }
        return new Promise((r) => setTimeout(() => r({ asked: [a.width, a.height], got: [w.innerWidth, w.innerHeight] }), 500));
      }
      case 'click': {
        // What a button in the window would do: click Spotify's own control in the page.
        const el = document.querySelector<HTMLElement>(`[data-testid="${a.testid ?? 'control-button-playpause'}"]`);
        if (!el) return { error: `no [data-testid=${a.testid}]` };
        const before = el.getAttribute('aria-label');
        el.click();
        return new Promise((r) => setTimeout(() => r({ before, after: el.getAttribute('aria-label') }), 800));
      }
      case 'auto': {
        // Chrome opens a picture-in-picture window by itself when the person switches away from a
        // tab playing sound, if the page asks to (Media Session 'enterpictureinpicture').
        const ms = navigator.mediaSession as MediaSession & { setActionHandler(a: string, h: (() => void) | null): void };
        try {
          ms.setActionHandler('enterpictureinpicture', () => { lab.autoCalls = (lab.autoCalls ?? 0) + 1; void open(); });
          return { registered: true };
        } catch (e) {
          return { registered: false, error: String((e as Error)?.message || e) };
        }
      }
      case 'look': {
        // Spotify's styles in the window: its stylesheets copied in, then what the window can use
        // (its font, its colour variables).
        const w = lab.win;
        if (!w || w.closed) return { error: 'no window open' };
        const d = w.document;
        let links = 0, inline = 0;
        for (const el of document.querySelectorAll('link[rel=stylesheet], style')) {
          if (el instanceof HTMLLinkElement) { const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = el.href; d.head.append(l); links++; }
          else { const st = d.createElement('style'); st.textContent = el.textContent; d.head.append(st); inline++; }
        }
        d.documentElement.className = document.documentElement.className;
        const family = getComputedStyle(document.body).fontFamily;
        const rootVars = ['--background-base', '--text-base', '--essential-bright-accent', '--background-highlight', '--text-subdued'];
        return new Promise((r) => setTimeout(async () => {
          const first = family.split(',')[0]!.trim();
          let loadErr: string | null = null;
          await Promise.all([`400 16px ${first}`, `700 16px ${first}`, `400 16px SpotifyMixUI-Cyrl`]
            .map((f) => d.fonts.load(f).catch((e) => { loadErr = String(e); })));
          await d.fonts.ready;
          const probe = d.createElement('div');
          probe.className = document.body.className;
          probe.textContent = 'Probe';
          d.body.append(probe);
          const cs = w.getComputedStyle(d.documentElement);
          const pageRoot = getComputedStyle(document.documentElement);
          r({
            links, inline, family,
            fontLoaded: d.fonts.check(`16px ${first}`),
            loadErr,
            probeFont: w.getComputedStyle(probe).fontFamily.slice(0, 40),
            fontFaces: [...d.fonts].filter((f) => f.status === 'loaded').map((f) => f.family).filter((f, i, a) => a.indexOf(f) === i).slice(0, 8),
            vars: Object.fromEntries(rootVars.map((v) => [v, { window: cs.getPropertyValue(v).trim(), page: pageRoot.getPropertyValue(v).trim() }])),
            rootClass: document.documentElement.className.slice(0, 120),
            bodyClass: document.body.className.slice(0, 120),
          });
        }, 1500));
      }
      case 'close': {
        lab.win?.close();
        document.getElementById(BUTTON_ID)?.remove();
        return { closed: true };
      }
      default:
        throw new Error("pipLab: do is 'arm' | 'result' | 'resize' | 'click' | 'close'");
    }
  };
}
