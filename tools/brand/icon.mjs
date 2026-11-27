// Singable's icon in public/ (16, 48, 128 px), from the mark in src/shared/mark.ts: one line, the
// ring of 아 running up into an A whose upright and bar are ㅏ. Neutral: white on Spotify's near-black;
// on Spotify's tab the extension draws it in the song's colours instead (src/background/songColours.ts).
// Rendered by headless Chrome (macOS path; set CHROME for another):
//   node tools/brand/icon.mjs                   the three icons in public/
//   node tools/brand/icon.mjs out.png 512       one size, elsewhere (store images)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const src = readFileSync(new URL('../../src/shared/mark.ts', import.meta.url), 'utf8');
const get = (name) => src.match(new RegExp(`${name} = '?([^';]+)'?;`))[1];
const [path, stroke, strokeSmall, corner] = [get('MARK_PATH'), get('MARK_STROKE'), get('MARK_STROKE_SMALL'), get('MARK_CORNER')];
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dir = mkdtempSync(join(tmpdir(), 'singable-icon-'));

/** pad: transparent margin, in pixels (the stores' 128 px icon is 96 px of artwork inside 16 px). */
function render(out, size, pad = 0, ground = '#121212', mark = '#ffffff') {
  const page = join(dir, `${size}.html`);
  const art = size - 2 * pad;
  const w = art <= 32 ? strokeSmall : stroke;
  writeFileSync(page, `<html><body style="margin:0;background:transparent"><svg width="${art}" height="${art}" viewBox="0 0 128 128" style="display:block;margin:${pad}px"><rect width="128" height="128" rx="${corner}" fill="${ground}"/><path d="${path}" fill="none" stroke="${mark}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/></svg></body></html>`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000',
    `--window-size=${size},${size}`, `--screenshot=${out}`, `file://${page}`], { stdio: 'ignore' });
}

const [out, size] = process.argv.slice(2);
if (out) render(out, Number(size ?? 128));
else for (const s of [16, 48, 128]) render(new URL(`../../public/icon${s}.png`, import.meta.url).pathname, s, s === 128 ? 16 : 0);
