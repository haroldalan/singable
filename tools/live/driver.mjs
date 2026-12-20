// Live-test driver for Chrome (branded Chrome ignores --load-extension since v137, and
// Chrome for Testing has no Widevine, so Spotify cannot play there).
//
// Starts Google Chrome with the test profile (.live/chrome-profile) over a debugging pipe,
// loads the unpacked extension through CDP, and serves commands on 127.0.0.1:9444 until
// stopped. Use tools/live/ctl.mjs to talk to it.
//
//   node tools/live/driver.mjs [extensionDir]     (default: .output/chrome-mv3)
//
// Sign-in: Spotify refuses a remote-controlled browser at login, so sign the profile in
// once with plain Chrome:  open -na "Google Chrome" --args --user-data-dir=$PWD/.live/chrome-profile
//
// Firefox: SK_BROWSER=firefox node tools/live/driver.mjs [extensionDir]  (default:
// .output/firefox-mv3). WebDriver BiDi instead of CDP: the add-on is installed as a temporary
// add-on; eval, shot, click, clickAt, key, goto, reload, logs, newTab, closeTabs, tabs work;
// the CDP-only commands (sw, frames, swNetwork, shotTab "popup", popup) don't. The toolbar
// button is pressed with `__skDev.toolbarClick()` from the Spotify page, in either browser. Its profile is .live/firefox-profile; sign
// it in once with plain Firefox:
//   /Applications/Firefox.app/Contents/MacOS/firefox -no-remote -profile $PWD/.live/firefox-profile
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const root = path.resolve(import.meta.dirname, '../..');
const FIREFOX = process.env.SK_BROWSER === 'firefox';
const extDir = path.resolve(root, process.argv[2] || (FIREFOX ? '.output/firefox-mv3' : '.output/chrome-mv3'));
// SK_PORT: another port, to run a second browser beside the first (e.g. Spotify playing on another device).
const PORT = Number(process.env.SK_PORT) || 9444;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = FIREFOX
  ? await puppeteer.launch({
      browser: 'firefox',
      executablePath: '/Applications/Firefox.app/Contents/MacOS/firefox',
      userDataDir: path.join(root, '.live/firefox-profile'),
      headless: false,
      defaultViewport: null,
      args: ['-width', '1400', '-height', '950'],
      // Spotify plays through Widevine, which Firefox fetches on its own; autoplay for the test player.
      // The test player is silent whatever Spotify's own volume says (its mute button doesn't
      // take before a device is active): no sound from a test run.
      extraPrefsFirefox: {
        'media.eme.enabled': true, 'media.gmp-widevinecdm.enabled': true, 'media.autoplay.default': 0, 'media.volume_scale': '0.0',
        // Puppeteer switches off the updater that installs Widevine: without it Firefox never
        // registers the component, Spotify's player waits for it for ever and nothing plays.
        'media.gmp-manager.updateEnabled': true, 'media.gmp-provider.enabled': true, 'media.gmp-widevinecdm.visible': true,
        // Links that open a new page open a tab, as in everyday Firefox (automation's default is
        // a new window): a tab switch hides Spotify's page, which the mini player tests need.
        'browser.link.open_newwindow': 3, 'browser.link.open_newwindow.restriction': 0,
        // The add-on's access to Spotify's site, granted as a user grants it when asked: a
        // temporary install otherwise starts without it, and none of its scripts run.
        'extensions.originControls.grantByDefault': true },
    })
  : await puppeteer.launch({
      executablePath: CHROME,
      userDataDir: path.join(root, '.live/chrome-profile'),
      headless: false,
      pipe: true,
      enableExtensions: true,
      defaultViewport: null,
      // Hidden tabs and windows slowed as in everyday Chrome (Puppeteer turns that off), so what
      // runs behind another tab is measured as users get it. SK_UNTHROTTLED=1: Puppeteer's way.
      // No "controlled by automated test software" bar: Chrome draws it inside every window,
      // the mini player's too, where it took 90 px a user never loses (2026-12-20).
      ignoreDefaultArgs: ['--enable-automation', ...(process.env.SK_UNTHROTTLED === '1' ? [] : ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])],
      args: [
        // SK_FEATURES=A,B: Chrome features to switch on (ones Chrome rolls out gradually stay off
        // in a test browser, which fetches no rollout config).
        ...(process.env.SK_FEATURES ? [`--enable-features=${process.env.SK_FEATURES}`] : []),
        // No --window-size: Chrome applies it to every new window, picture-in-picture ones too
        // (a mini player asked for at 340x200 opened at 80% of the screen). The window is sized
        // below, once open.
        '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
        // SK_UI_LANG=id: Chrome in another language (macOS reads AppleLanguages), to see the
        // extension's own words in that language (public/_locales).
        ...(process.env.SK_UI_LANG ? ['-AppleLanguages', `(${process.env.SK_UI_LANG})`, `--lang=${process.env.SK_UI_LANG}`] : []),
        // SK_MUTE=1: no sound from the test browser (user tests that play songs for a long time).
        // Chrome then counts no tab as audible, so what depends on that (opening the mini player
        // by itself on a tab switch) never happens: SK_MUTE=tab mutes the tabs instead (below),
        // which is as silent and leaves them audible to Chrome.
        ...(process.env.SK_MUTE === '1' ? ['--mute-audio'] : []),
      ],
    });

let extId = null;
// Installing starts the extension's storage afresh, so the settings (the owner's, when they are
// testing) are read first and put back, and kept on disk for the next start (lost three times
// before this, 2026-12-21). Chrome only.
const KEPT = path.join(root, '.live/kept-settings.json');
const readKept = () => { try { return JSON.parse(fs.readFileSync(KEPT, 'utf8')); } catch { return null; } };
const some = (o) => !!o && typeof o === 'object' && Object.keys(o).length > 0;
async function install() {
  const onDisk = readKept();
  const known = extId ?? onDisk?.extId;
  let kept = known ? await inExtensionPage(() => chrome.storage.sync.get(null), undefined, known).catch(() => null) : null;
  if (!some(kept)) kept = onDisk?.settings ?? null;
  if (extId) await browser.uninstallExtension(extId).catch(() => {});
  // SK_NO_EXT=1: Spotify alone, to tell what is Spotify's behaviour from what is ours.
  if (process.env.SK_NO_EXT === '1') return (extId = null);
  extId = await browser.installExtension(extDir);
  if (some(kept)) {
    await inExtensionPage((v) => chrome.storage.sync.set(v), kept).catch((e) => console.log(`settings not put back: ${e.message}`));
    fs.writeFileSync(KEPT, JSON.stringify({ extId, settings: kept }));
  }
  return extId;
}
// Twice: a first install over the copy a previous run left in the profile was seen, in Chrome and
// Firefox (2026-12-20), not to run on Spotify; uninstalling it and installing again does.
await install();
await install();

/** SK_MUTE=tab: mutes every tab through the extension (silent, yet audible to Chrome). */
async function muteTabs() {
  if (FIREFOX || process.env.SK_MUTE !== 'tab' || !extId) return null;
  for (let i = 0; i < 20; i++) {
    const t = await workerTarget();
    if (t) {
      const w = await t.worker();
      return w.evaluate(`chrome.tabs.query({}).then((ts) => Promise.all(ts.map((t) => chrome.tabs.update(t.id, { muted: true })))).then((ts) => ts.length)`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

const logs = [];
function watch(page) {
  page.on('console', (m) => {
    logs.push(`[${m.type()}] ${m.text()}`.slice(0, 600));
    if (logs.length > 4000) logs.splice(0, 1000);
  });
}

async function spotifyPage() {
  const pages = await browser.pages();
  const host = (p) => { try { return new URL(p.url()).hostname; } catch { return ''; } };
  let page = pages.find((p) => host(p) === 'open.spotify.com');
  if (!page) {
    page = pages[0] ?? (await browser.newPage());
    watch(page);
    // A slow connection has kept Spotify's page from loading in time (2026-12-21): try again.
    for (let i = 1; ; i++) {
      try { await page.goto('https://open.spotify.com/', { waitUntil: 'domcontentloaded', timeout: 45000 }); break; }
      catch (e) { if (i >= 4) throw e; console.log(`Spotify's page didn't load (${e.message}); trying again`); }
    }
  }
  if (!page.__watched) { watch(page); page.__watched = true; }
  return page;
}
// A tab restored at startup loaded before the extension: reload it. A slow connection has kept
// Spotify's page from loading in time (2026-12-21): try again rather than give up.
for (let i = 1; ; i++) {
  try { await (await spotifyPage()).reload({ waitUntil: 'domcontentloaded', timeout: 45000 }); break; }
  catch (e) { if (i >= 4) throw e; console.log(`Spotify's page didn't load (${e.message}); trying again`); }
}
await muteTabs();
if (!FIREFOX) {
  // SK_WINDOW=w,h: the test window's size (default 1400,950).
  const [width, height] = (process.env.SK_WINDOW || '1400,950').split(',').map(Number);
  const cdp = await (await spotifyPage()).createCDPSession();
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width, height } }).catch(() => {});
  await cdp.detach().catch(() => {});
}

async function pipPage() {
  for (const p of await browser.pages()) {
    if (p.url() !== 'about:blank') continue;
    if (await p.evaluate(() => matchMedia('(display-mode: picture-in-picture)').matches).catch(() => false)) return p;
  }
  throw new Error('no picture-in-picture window open');
}

/** Runs `fn(arg)` in a page of the extension's own (its popup's address), then closes it. Chrome only. */
async function inExtensionPage(fn, arg, id = extId) {
  if (FIREFOX || !id) return null;
  const p = await browser.newPage();
  try {
    await p.goto(`chrome-extension://${id}/popup.html`, { waitUntil: 'load', timeout: 10000 });
    return await p.evaluate(fn, arg);
  } finally {
    await p.close();
  }
}

async function workerTarget() {
  const targets = browser.targets();
  return targets.find((t) => t.type() === 'service_worker' && t.url().includes(extId));
}

let popupPage = null;
function thePopup() {
  if (!popupPage || popupPage.isClosed()) throw new Error('no popup open: popupOpen first');
  return popupPage;
}
const netSeen = [];
const handlers = {
  async eval({ js }) {
    const page = await spotifyPage();
    return page.evaluate(`(async () => { return (${js}); })()`);
  },
  /**
   * eval without a user gesture (Chrome): Puppeteer's eval counts as one, which gives the page a
   * few seconds of user activation and hides whether something needs a real click or key press.
   */
  async evalQuiet({ js }) {
    if (FIREFOX) throw new Error('evalQuiet: Chrome only (CDP)');
    const page = await spotifyPage();
    const cdp = await page.createCDPSession();
    try {
      const r = await cdp.send('Runtime.evaluate', { expression: `(async () => { return (${js}); })()`, awaitPromise: true, returnByValue: true, userGesture: false });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    } finally {
      await cdp.detach().catch(() => {});
    }
  },
  async sw({ js }) {
    const t = await workerTarget();
    if (!t) throw new Error('no extension service worker');
    const w = await t.worker();
    return w.evaluate(`(async () => { return (${js}); })()`);
  },
  async shot({ file, selector }) {
    const page = await spotifyPage();
    const out = path.resolve(file || path.join(root, '.live/shot.png'));
    if (selector) {
      const el = await page.$(selector);
      if (!el) throw new Error(`no element ${selector}`);
      await el.screenshot({ path: out });
    } else await page.screenshot({ path: out });
    return out;
  },
  /**
   * Records what the screen shows while `js` runs in the page: CDP screencast frames for `ms`
   * milliseconds, saved as JPEGs in `dir` (named by ms since the start). For pop-in and
   * animation checks that DOM reads can't see (e.g. during Spotify's view transitions).
   */
  async frames({ js, click, clicks, url, ms = 800, dir, maxWidth = 1400, quality = 70 }) {
    // url: a new tab, popup-sized, recorded while it loads ("popup": the extension's popup page).
    const page = url ? await browser.newPage() : await spotifyPage();
    if (url) await page.setViewport({ width: 360, height: 600 });
    const out = path.resolve(dir || path.join(root, '.live/frames'));
    fs.mkdirSync(out, { recursive: true });
    for (const f of fs.readdirSync(out)) if (f.endsWith('.jpg')) fs.unlinkSync(path.join(out, f));
    const cdp = await page.createCDPSession();
    const got = [];
    let t0 = 0;
    cdp.on('Page.screencastFrame', (f) => {
      got.push({ at: f.metadata.timestamp * 1000, data: f.data });
      void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality, maxWidth, maxHeight: 2000, everyNthFrame: 1 });
    await new Promise((r) => setTimeout(r, 300));
    t0 = Date.now();
    // A real mouse click ({x, y}), e.g. on our controls in their closed shadow root; or page js.
    // Or several ({x, y, wait}: ms to wait before that click).
    if (url) await page.goto(url === 'popup' ? `chrome-extension://${extId}/popup.html` : url, { waitUntil: 'load' });
    else if (clicks) for (const c of clicks) { await new Promise((r) => setTimeout(r, c.wait ?? 0)); await page.mouse.click(c.x, c.y); }
    else if (click) await page.mouse.click(click.x, click.y);
    else await page.evaluate(js);
    await new Promise((r) => setTimeout(r, ms));
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
    if (url) await page.close();
    const files = got.filter((f) => f.at >= t0 - 50).map((f) => {
      const name = `${String(Math.round(f.at - t0)).padStart(5, '0')}.jpg`;
      fs.writeFileSync(path.join(out, name), Buffer.from(f.data, 'base64'));
      return name;
    });
    return { dir: out, files };
  },
  async click({ selector }) {
    const page = await spotifyPage();
    await page.click(selector);
    return 'clicked';
  },
  async clickAt({ x, y }) {
    const page = await spotifyPage();
    await page.mouse.click(x, y);
    return 'clicked';
  },
  async key({ key }) {
    const page = await spotifyPage();
    await page.keyboard.press(key);
    return 'pressed';
  },
  // ── As a person would: typing, key chords, the mouse wheel, hovering (user tests) ──
  async type({ text }) {
    const page = await spotifyPage();
    await page.keyboard.type(text, { delay: 30 });
    return 'typed';
  },
  /** Keys held together, e.g. {"keys": ["Alt", "Shift", "KeyR"]}. */
  async combo({ keys }) {
    const page = await spotifyPage();
    for (const k of keys) await page.keyboard.down(k);
    for (const k of [...keys].reverse()) await page.keyboard.up(k);
    return 'pressed';
  },
  async scroll({ x, y, dy = 400, dx = 0 }) {
    const page = await spotifyPage();
    await page.mouse.move(x, y);
    await page.mouse.wheel({ deltaX: dx, deltaY: dy });
    return 'scrolled';
  },
  async hover({ x, y }) {
    const page = await spotifyPage();
    await page.mouse.move(x, y);
    return 'hovered';
  },
  // ── The popup, in a tab of its own at the popup’s size (360 px) (the toolbar's popup can't be driven) ──
  // It shows the Spotify tab, as the toolbar's popup does. scheme: "light" or "dark", as the
  // system's setting would make it. Unlike the toolbar's popup, it stays open when you go back
  // to Spotify: popupClose closes it, as clicking away from the real one would.
  async popupOpen({ scheme } = {}) {
    if (popupPage && !popupPage.isClosed()) await popupPage.close();
    popupPage = await browser.newPage();
    await popupPage.setViewport({ width: 360, height: 600, deviceScaleFactor: 2 });
    if (scheme) await popupPage.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await popupPage.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, 400));
    return 'open';
  },
  async popupShot({ file }) {
    const out = path.resolve(file || path.join(root, '.live/popup.png'));
    await thePopup().screenshot({ path: out, fullPage: true });
    return out;
  },
  async popupClick({ x, y }) { await thePopup().mouse.click(x, y); return 'clicked'; },
  async popupKey({ key }) { await thePopup().keyboard.press(key); return 'pressed'; },
  async popupType({ text }) { await thePopup().keyboard.type(text, { delay: 30 }); return 'typed'; },
  async popupScroll({ x = 160, y = 300, dy = 300 }) { const p = thePopup(); await p.mouse.move(x, y); await p.mouse.wheel({ deltaY: dy }); return 'scrolled'; },
  /** A screenshot of another tab (a page a link opened): {index} as `tabs` lists them, default the last. */
  async tabShot({ index, file }) {
    const pages = await browser.pages();
    const page = pages[index ?? pages.length - 1];
    if (!page) throw new Error('no such tab');
    await page.bringToFront();
    await new Promise((r) => setTimeout(r, 800));
    const out = path.resolve(file || path.join(root, '.live/tab.png'));
    await page.screenshot({ path: out });
    return { url: page.url(), file: out };
  },
  async popupClose() {
    if (popupPage && !popupPage.isClosed()) await popupPage.close();
    popupPage = null;
    await (await spotifyPage()).bringToFront();
    return 'closed';
  },
  async goto({ url }) {
    const page = await spotifyPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return page.url();
  },
  async reload({ ext }) {
    // install() keeps the settings.
    if (ext) await install();
    const page = await spotifyPage();
    // With the mini player open, a reload's load event has been seen never to come: go to the
    // same address instead after a while.
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 })
      .catch(() => page.goto(page.url(), { waitUntil: 'domcontentloaded', timeout: 30000 }));
    await muteTabs();
    return { extId, url: page.url() };
  },
  async logs({ match, n }) {
    const re = match ? new RegExp(match) : null;
    return logs.filter((l) => !re || re.test(l)).slice(-(n || 80));
  },
  /** Closes every tab but Spotify's (e.g. one a link opened) and its mini player, and brings Spotify's to the front. */
  async closeOthers() {
    const page = await spotifyPage();
    let n = 0;
    // Not the mini player: it is a page too, and the test may still be using it.
    const pip = await pipPage().catch(() => null);
    for (const p of await browser.pages()) if (p !== page && p !== pip) { await p.close(); n++; }
    await page.bringToFront();
    return n;
  },
  async clearLogs() { logs.length = 0; return 'ok'; },
  async url() { return (await spotifyPage()).url(); },
  async targets() { return { extId, targets: browser.targets().map((t) => `${t.type()} ${t.url().slice(0, 120)}`) }; },
  /**
   * The extension worker's outgoing requests (URL, Origin, Referer, User-Agent as sent) while
   * `js` runs in the Spotify page, for `ms` milliseconds. From Chrome's network log.
   */
  async swNetwork({ js, ms = 4000, match = '' }) {
    const target = browser.targets().find((t) => t.type() === 'service_worker' && t.url().includes(extId));
    if (!target) throw new Error('extension worker not running');
    const cdp = await target.createCDPSession();
    const seen = new Map();
    // Cookies by name only: their values never leave the browser.
    const pick = (h = {}) => Object.fromEntries(Object.entries(h).filter(([k]) => /^(origin|referer|user-agent|sec-fetch-site|sec-fetch-mode|cookie)$/i.test(k))
      .map(([k, v]) => (/^cookie$/i.test(k) ? [k, String(v).split(';').map((c) => c.split('=')[0].trim()).join(', ')] : [k, v])));
    cdp.on('Network.requestWillBeSent', (e) => { if (!match || e.request.url.includes(match)) seen.set(e.requestId, { url: e.request.url.slice(0, 80), method: e.request.method, headers: pick(e.request.headers) }); });
    cdp.on('Network.requestWillBeSentExtraInfo', (e) => { const r = seen.get(e.requestId); if (r) r.sentHeaders = pick(e.headers); });
    await cdp.send('Network.enable');
    const page = await spotifyPage();
    await page.evaluate(js);
    await new Promise((r) => setTimeout(r, ms));
    await cdp.detach();
    return [...seen.values()];
  },
  /** Screenshots a page in a separate tab (e.g. the popup: {"url":"popup"}), then closes it. */
  async shotTab({ url, file, width = 360, height = 600, scheme }) {
    const page = await browser.newPage();
    try {
      await page.setViewport({ width, height, deviceScaleFactor: 2 });
      // scheme: "light" or "dark", as the system's setting would make it.
      if (scheme) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      await page.goto(url === 'popup' ? `chrome-extension://${extId}/popup.html` : url, { waitUntil: 'load' });
      await new Promise((r) => setTimeout(r, 500));
      const out = path.resolve(file || path.join(root, '.live/tab.png'));
      await page.screenshot({ path: out, fullPage: true });
      return out;
    } finally {
      await page.close();
    }
  },
  /**
   * Opens another tab and leaves it in front ({"url": ...}; default example.com), so the
   * Spotify tab is in the background: for `__skDev.toolbarClick()` from another site.
   */
  /** Brings a tab to the front (a tab switch, as a click on the tab), by address and index. */
  async front({ match, index = 0 }) {
    const page = (await browser.pages()).filter((p) => p.url().includes(match))[index];
    if (!page) throw new Error(`no tab with ${match} in its address`);
    await page.bringToFront();
    return page.url();
  },
  /** eval in another tab, one whose address contains match (e.g. chrome://media-engagement). */
  async evalIn({ match, js, index = 0 }) {
    // index: which of the matching tabs, in tab order (two Spotify tabs share an address).
    const page = (await browser.pages()).filter((p) => p.url().includes(match))[index];
    if (!page) throw new Error(`no tab with ${match} in its address`);
    return page.evaluate(`(async () => { return (${js}); })()`);
  },
  /**
   * Captures another tab, one whose address contains match ({match, file, selector, index}):
   * selector, just that element (e.g. "iframe", a layout lab's frame at a size the screen can't
   * give the floating window). The tab is brought to the front (a background tab draws no frames).
   */
  async shotIn({ match, file, selector, index = 0 }) {
    const page = (await browser.pages()).filter((p) => p.url().includes(match))[index];
    if (!page) throw new Error(`no tab with ${match} in its address`);
    await page.bringToFront();
    const out = path.resolve(file || path.join(root, '.live/tab.png'));
    const el = selector ? await page.$(selector) : null;
    if (selector && !el) throw new Error(`no ${selector} in that tab`);
    await (el || page).screenshot({ path: out });
    return out;
  },
  async newTab({ url = 'https://example.com/' }) {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.bringToFront();
    await muteTabs();
    return (await browser.pages()).map((p) => p.url());
  },
  /** Closes every tab but Spotify's ({"spotify": true}: Spotify's too, leaving a blank one), and says what is left. */
  async closeTabs({ spotify = false } = {}) {
    const pages = await browser.pages();
    const isSpotify = (p) => p.url().startsWith('https://open.spotify.com/');
    const close = pages.filter((p) => spotify || !isSpotify(p));
    if (close.length === pages.length) await browser.newPage(); // a window with no tab closes
    for (const p of close) await p.close().catch(() => {});
    return (await browser.pages()).map((p) => p.url());
  },
  /**
   * Has the Spotify page believe its window is this size ({"width": 2200, "height": 1200}), for
   * layouts the laptop screen is too small for (Spotify shows its mini player button only in
   * a wide window). No size: the real window again.
   */
  /** {width, height, scale}: the page's size (scale: device pixels per px, 2 for sharp captures); no width: back to the window's. */
  async viewport({ width, height = 1100, scale = 1 } = {}) {
    const page = await spotifyPage();
    await page.setViewport(width ? { width, height, deviceScaleFactor: scale } : null);
    return page.evaluate('[innerWidth, innerHeight]');
  },
  /** The tabs open, in order, and which is in front (as the page itself sees it). */
  // ── The floating (Document Picture-in-Picture) window: Chrome lists it as a page of its own ──
  async pipEval({ js }) {
    return (await pipPage()).evaluate(`(async () => { return (${js}); })()`);
  },
  async pipShot({ file }) {
    const out = path.resolve(file || path.join(root, '.live/pip.png'));
    await (await pipPage()).screenshot({ path: out });
    return out;
  },
  /**
   * The mini player's window at another size: {width, height} of the page inside it, through
   * the window's own bounds (Chrome, CDP). Never emulated: an emulated page larger than its
   * window is drawn cut off in the real window (the owner saw it, 2026-12-20). Returns the size
   * the window really took (the browser may cap it).
   */
  async pipSize({ width, height }) {
    if (FIREFOX) throw new Error('pipSize: Chrome only');
    const page = await pipPage();
    const cdp = await page.createCDPSession();
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    const inner = await page.evaluate(() => [innerWidth, innerHeight, outerWidth, outerHeight]);
    // Kept on screen: a window grown past the screen's edge can't be judged by looking at it.
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: 80, top: 60, width: width + (inner[2] - inner[0]), height: height + (inner[3] - inner[1]) } });
    await new Promise((r) => setTimeout(r, 400));
    return { asked: [width, height], got: await page.evaluate(() => [innerWidth, innerHeight]) };
  },
  /**
   * The mini player as it is on screen: its window's pixels, frame and all (macOS screencapture),
   * not the page drawn on its own. What the owner sees.
   */
  async pipScreen({ file }) {
    const out = path.resolve(file || path.join(root, '.live/pip-screen.png'));
    const page = await pipPage();
    const [x, y, w, h] = await page.evaluate(() => [screenX, screenY, outerWidth, outerHeight]);
    const { execFileSync } = await import('node:child_process');
    execFileSync('screencapture', ['-x', '-R', `${x},${y},${w},${h}`, out]);
    return { file: out, window: { x, y, w, h }, page: await page.evaluate(() => [innerWidth, innerHeight]) };
  },
  /** A real click in the window (by selector, or at x, y), which gives it user activation. */
  /** Chrome's script time (ms) over a few seconds, in Spotify's page and in the mini player: what our work costs. */
  async cpu({ seconds = 5 }) {
    const pages = { page: await spotifyPage(), pip: await pipPage().catch(() => null) };
    const read = async () => Object.fromEntries(await Promise.all(Object.entries(pages).filter(([, p]) => p).map(async ([k, p]) => [k, (await p.metrics()).ScriptDuration])));
    const a = await read();
    await new Promise((r) => setTimeout(r, seconds * 1000));
    const b = await read();
    return Object.fromEntries(Object.keys(b).map((k) => [k, `${Math.round(((b[k] - a[k]) * 1000) / seconds)} ms of script a second`]));
  },
  /** The mouse wheel over a point of the mini player (default: its middle), as a person scrolls. */
  async pipWheel({ x, y, dy = 200 }) {
    const p = await pipPage();
    const vp = await p.evaluate(() => [innerWidth, innerHeight]);
    await p.mouse.move(x ?? vp[0] / 2, y ?? vp[1] / 2);
    await p.mouse.wheel({ deltaY: dy });
    return 'scrolled';
  },
  /** {reduce}: the mini player's window as if the system asked for reduced motion (false: as it was). */
  async pipMedia({ reduce = true }) {
    const p = await pipPage();
    await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }]);
    return p.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  },
  /**
   * Records the bodies of the Spotify tab's responses whose address contains match, from now on
   * ({"match": "remote-config"}); netGet returns them (base64 for binary ones).
   */
  async netWatch({ match }) {
    const page = await spotifyPage();
    netSeen.length = 0;
    page.removeAllListeners('response');
    page.on('response', async (r) => {
      if (!r.url().includes(match)) return;
      try {
        const buf = await r.buffer();
        const text = buf.toString('utf8');
        netSeen.push({ url: r.url(), status: r.status(), type: r.headers()['content-type'], body: /[\x00-\x08]/.test(text) ? buf.toString('base64') : text });
      } catch (e) { netSeen.push({ url: r.url(), error: String(e) }); }
    });
    return 'watching';
  },
  async netGet() {
    return netSeen;
  },
  /** A real key press in the mini player's window ({"key": "Space"}; {"keys": [...]} for a chord). */
  async pipKey({ key, keys }) {
    const p = await pipPage();
    if (keys) {
      for (const k of keys) await p.keyboard.down(k);
      for (const k of [...keys].reverse()) await p.keyboard.up(k);
    } else await p.keyboard.press(key);
    return 'pressed';
  },
  async pipClick({ selector, x, y }) {
    const page = await pipPage();
    if (selector) await page.click(selector);
    else await page.mouse.click(x, y);
    return 'clicked';
  },
  async tabs() {
    return Promise.all((await browser.pages()).map(async (p) => ({ url: p.url(), front: await p.evaluate('document.visibilityState === "visible"').catch(() => null) })));
  },
  /** Evaluates js in the popup as the toolbar button opened it (not a tab); null when none is open. */
  async popup({ js = 'document.body.innerText' }) {
    const target = browser.targets().find((t) => t.url().startsWith(`chrome-extension://${extId}/popup.html`));
    const page = await target?.asPage();
    return page ? page.evaluate(`(async () => { return (${js}); })()`) : null;
  },
  /** Evaluates js in a separate tab at url (e.g. chrome://extensions), then closes it. */
  async inTab({ url, js, wait }) {
    const page = await browser.newPage();
    try {
      await page.goto(url, { waitUntil: 'load' });
      if (wait) await new Promise((r) => setTimeout(r, wait));
      return await page.evaluate(`(async () => { return (${js}); })()`);
    } finally {
      await page.close();
    }
  },
  /** Sets a test cookie ({name, value, domain}), to see whether the extension's requests carry cookies. */
  async setCookie({ name, value = '1', domain }) {
    await browser.setCookie({ name, value, domain, path: '/', secure: true, sameSite: 'None', expires: Date.now() / 1000 + 3600 });
    return (await browser.cookies()).filter((c) => c.name === name).map((c) => `${c.name} @ ${c.domain}`);
  },
  async deleteCookie({ name, domain }) {
    await browser.deleteCookie({ name, domain, path: '/', value: '' });
    return (await browser.cookies()).filter((c) => c.name === name).length;
  },
  /** Stops the extension's service worker, as Chrome does after 30 s idle: the next message wakes a fresh one. */
  async stopWorker() {
    const page = await spotifyPage();
    const cdp = await page.createCDPSession();
    try {
      await cdp.send('ServiceWorker.enable');
      await cdp.send('ServiceWorker.stopAllWorkers');
    } finally {
      await cdp.detach().catch(() => {});
    }
    return 'stopped';
  },
  async quit() { setTimeout(() => browser.close().then(() => process.exit(0)), 50); return 'bye'; },
};

http.createServer(async (req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    try {
      const { cmd, ...args } = JSON.parse(body || '{}');
      const fn = handlers[cmd];
      if (!fn) throw new Error(`unknown command ${cmd}`);
      const out = await fn(args);
      res.end(JSON.stringify({ ok: true, out }));
    } catch (e) {
      res.end(JSON.stringify({ ok: false, error: String(e?.stack || e) }));
    }
  });
}).listen(PORT, '127.0.0.1', () => console.log(`driver ready on ${PORT}, extension ${extId} from ${extDir}`));

browser.on('disconnected', () => process.exit(0));
fs.writeFileSync(path.join(root, '.live/driver.pid'), String(process.pid));
