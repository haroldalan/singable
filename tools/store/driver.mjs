// Store driver: a Chrome with its own profile (.live/store-profile), driven over CDP, for the
// store dashboards. Chrome lets no extension (Claude in Chrome included) script its own Web Store
// pages; CDP can, and it can fill file inputs (screenshots) without a file picker.
//
// Sign in once with plain Chrome (no automation while signing in), then quit that window:
//   open -na "Google Chrome" --args --user-data-dir=$PWD/.live/store-profile https://chrome.google.com/webstore/devconsole
// Then:  node tools/store/driver.mjs   and send commands to 127.0.0.1:9445 (JSON {cmd, ...}):
//   goto {url} · eval {js} · click {selector} · clickAt {x, y} · type {text} · key {key}
//   upload {selector, files: [paths]} · shot {file?, full?} · tabs · close {tab} · quit
// Every command acts on the tab in front (`tab: n` for another).
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve(import.meta.dirname, '../..');
const PORT = 9445;
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  userDataDir: path.join(root, '.live/store-profile'),
  headless: false,
  pipe: true,
  defaultViewport: null,
  // Puppeteer's stand-in keychain can't read cookies a plain Chrome saved with the real one (and
  // Chrome then drops them): use the real keychain, so the sign-in carries over.
  ignoreDefaultArgs: ['--use-mock-keychain', '--password-store=basic'],
  args: ['--no-first-run', '--no-default-browser-check', '--window-size=1400,950'],
});

// "Leave this page?" and other dialogs would hold a command for ever: accept them.
const handled = new WeakSet();
async function pageOf(tab) {
  const pages = await browser.pages();
  for (const p of pages) if (!handled.has(p)) { handled.add(p); p.on('dialog', (d) => d.accept().catch(() => {})); }
  if (!pages.length) return browser.newPage();
  if (tab != null) return pages[tab];
  for (const p of pages) if (await p.evaluate('document.visibilityState === "visible"').catch(() => false)) return p;
  return pages[pages.length - 1];
}

const handlers = {
  async goto({ url, tab }) {
    const page = await pageOf(tab);
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 60_000 }).catch(() => {});
    return page.url();
  },
  async eval({ js, tab }) {
    return (await pageOf(tab)).evaluate(`(async () => { return (${js}); })()`);
  },
  async click({ selector, tab }) {
    await (await pageOf(tab)).click(selector);
    return 'clicked';
  },
  async clickAt({ x, y, tab }) {
    await (await pageOf(tab)).mouse.click(x, y);
    return 'clicked';
  },
  async type({ text, tab }) {
    await (await pageOf(tab)).keyboard.type(text, { delay: 5 });
    return 'typed';
  },
  async key({ key, tab }) {
    await (await pageOf(tab)).keyboard.press(key);
    return 'pressed';
  },
  /** Fills a file input (the n-th match of `selector`, default the first) with local files. */
  async upload({ selector = 'input[type=file]', n = 0, files, tab }) {
    const inputs = await (await pageOf(tab)).$$(selector);
    if (!inputs[n]) throw new Error(`no file input ${selector} #${n} (found ${inputs.length})`);
    await inputs[n].uploadFile(...files.map((f) => path.resolve(f)));
    return `uploaded ${files.length}`;
  },
  async shot({ file, full = false, tab }) {
    const out = path.resolve(file || path.join(root, '.live/store-shot.png'));
    await (await pageOf(tab)).screenshot({ path: out, fullPage: full });
    return out;
  },
  /** Closes a tab (`tab: n`), leaving at least one. */
  async close({ tab }) {
    const pages = await browser.pages();
    if (pages.length > 1 && pages[tab]) await pages[tab].close();
    return (await browser.pages()).map((p, i) => `${i} ${p.url()}`);
  },
  async tabs() {
    return (await browser.pages()).map((p, i) => `${i} ${p.url()}`);
  },
  async quit() { setTimeout(() => browser.close().then(() => process.exit(0)), 50); return 'bye'; },
};

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    try {
      const { cmd, ...args } = JSON.parse(body || '{}');
      const fn = handlers[cmd];
      if (!fn) throw new Error(`unknown command ${cmd}`);
      res.end(JSON.stringify({ ok: true, out: await fn(args) }));
    } catch (e) {
      res.end(JSON.stringify({ ok: false, error: String(e?.stack || e) }));
    }
  });
}).listen(PORT, '127.0.0.1', () => console.log(`store driver ready on ${PORT}`));

browser.on('disconnected', () => process.exit(0));
