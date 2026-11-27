// Renders Singable's store images, README banner and social preview from the templates in this
// folder, with headless Chrome (macOS path; set CHROME for another). The mark is drawn from
// src/shared/mark.ts: this writes mark.js, which the templates load, before rendering.
//   node tools/brand/render.mjs          everything (store images in ../store-assets-singable,
//                                        or STORE=<folder>; README images in assets/)
//   node tools/brand/render.mjs mark     only mark.js (for opening a template by hand)
// Move the images being replaced into each folder's previous/ first, if they are worth keeping.
// The screenshots place the lyric captures in .live/brand/ (real captures of the extension on
// Spotify, cropped to the lyrics); assets/popup.png is retaken separately, not made here.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');
const STORE = process.env.STORE ?? join(ROOT, '../store-assets-singable');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const src = readFileSync(join(ROOT, 'src/shared/mark.ts'), 'utf8');
const get = (name) => src.match(new RegExp(`${name} = '?([^';]+)'?;`))[1];

writeFileSync(join(HERE, 'mark.js'), `// Made by tools/brand/render.mjs from src/shared/mark.ts: don't edit, run \`node tools/brand/render.mjs mark\`.
// Draws Singable's mark (white line, near-black rounded square) into each <i class="mark" data-size="N"></i>.
const MARK = { path: '${get('MARK_PATH')}', stroke: ${get('MARK_STROKE')}, corner: ${get('MARK_CORNER')} };
for (const el of document.querySelectorAll('i.mark')) {
  const s = el.dataset.size;
  el.outerHTML = \`<svg width="\${s}" height="\${s}" viewBox="0 0 128 128" aria-hidden="true"><rect x="0.75" y="0.75" width="126.5" height="126.5" rx="\${MARK.corner}" fill="#121212" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/><path d="\${MARK.path}" fill="none" stroke="#fff" stroke-width="\${MARK.stroke}" stroke-linecap="round" stroke-linejoin="round"/></svg>\`;
}
`);
if (process.argv[2] === 'mark') process.exit(0);

const TMP = join(HERE, '.render');
mkdirSync(TMP, { recursive: true });
/** Renders tools/brand/<page> at w × h CSS pixels (scale 2: twice that) to out (.png, or .jpg via sips). */
function render(page, w, h, out, scale = 1) {
  const png = out.endsWith('.jpg') ? join(TMP, 'out.png') : out;
  mkdirSync(dirname(out), { recursive: true });
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${scale}`,
    `--window-size=${w},${h}`, `--screenshot=${png}`, `file://${join(HERE, page)}`], { stdio: 'ignore' });
  if (png !== out) execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', png, '--out', out], { stdio: 'ignore' });
  console.log(out);
}

// The store screenshots, in upload order (docs/store-listing.md). *Words* are the white ones.
// [file, headline, subline, capture, in a browser window]
const SHOTS = [
  ['screenshot-1-korean-romanized', 'Sing K-pop *the way it sounds.*', 'Every line romanized, with the Hangul beneath, in time with the song.', 'kpop-romanized', true],
  ['screenshot-2-kpop-three-lines', 'Han/Rom/Eng, *one switch away.*', 'The Hangul, how it sounds and what it means, in your own language.', 'kpop-three'],
  ['screenshot-3-your-language', 'In your language, *not only English.*', 'Indonesian here. Spanish, Portuguese, Filipino and over 130 more.', 'kpop-indonesian'],
  ['screenshot-4-jpop', 'J-pop and anime, *as they’re sung.*', 'Japanese read word by word: は as “wa”, not “ha”.', 'jpop-romanized'],
  ['screenshot-5-every-script', 'Tamil, Hindi and *every other script.*', 'Indian songs back in their own script; Chinese, Thai, Arabic and more.', 'hero-tamil'],
  // Firefox only.
  ['screenshot-6-original-script', 'Your songs in *their own script.*', 'Hindi, Tamil and Punjabi songs, back in the script they were written in.', 'restored-hindi'],
  ['screenshot-7-found-lyrics', 'Lyrics *Spotify doesn’t have.*', 'Found on LRCLIB and YouTube Music, synced and credited in Spotify’s own lyrics view.', 'found'],
];
// The Chrome Web Store's localized screenshots (one set of five per store language, shown before
// the global ones to visitors in that language): the words in that language, and the
// captures with a translation line in it. Not checked by native speakers.
const LOCALIZED = {
  id: [
    ['Nyanyikan K-pop *sesuai bunyinya.*', 'Tiap baris dalam huruf Latin, Hangul di bawahnya, seirama dengan lagunya.'],
    ['Han/Rom/Indo, *satu klik saja.*', 'Hangul, cara bacanya, dan artinya dalam bahasa Indonesia.', 'kpop-three-id'],
    ['Dalam bahasamu, *bukan hanya Inggris.*', 'Bahasa Indonesia di sini, atau lebih dari 130 bahasa lain.', 'kpop-indonesian'],
    ['J-pop dan anime, *sesuai cara dinyanyikan.*', 'Bahasa Jepang dibaca kata demi kata: は dibaca “wa”, bukan “ha”.'],
    ['Tamil, Hindi, *dan aksara lain.*', 'Lagu India kembali ke aksara aslinya; juga Mandarin, Thai, Arab, dan lainnya.', 'hero-tamil-id'],
  ],
  es: [
    ['Canta K-pop *como suena.*', 'Cada línea romanizada, con el hangul debajo, al ritmo de la canción.'],
    ['Las tres líneas, *con un clic.*', 'El hangul, cómo suena y qué significa, en español.', 'kpop-three-es'],
    ['En tu idioma, *no solo en inglés.*', 'Aquí en español, o en cualquiera de más de 130 idiomas.', 'kpop-translated-es'],
    ['J-pop y anime, *como se cantan.*', 'El japonés leído palabra por palabra: は suena “wa”, no “ha”.'],
    ['Tamil, hindi y *todas las demás escrituras.*', 'Canciones indias en su escritura original; también chino, tailandés, árabe y más.', 'hero-tamil-es'],
  ],
  pt_BR: [
    ['Cante K-pop *do jeito que soa.*', 'Cada linha romanizada, com o hangul embaixo, no ritmo da música.'],
    ['As três linhas, *com um clique.*', 'O hangul, como soa e o que significa, em português.', 'kpop-three-pt'],
    ['No seu idioma, *não só em inglês.*', 'Aqui em português, ou em qualquer um de mais de 130 idiomas.', 'kpop-translated-pt'],
    ['J-pop e anime, *do jeito que se canta.*', 'O japonês lido palavra por palavra: は soa “wa”, não “ha”.'],
    ['Tâmil, hindi e *todas as outras escritas.*', 'Músicas indianas de volta à escrita original; também chinês, tailandês, árabe e mais.', 'hero-tamil-pt'],
  ],
};
const page = (h, s, capture, frame) =>
  `screenshot.html#${new URLSearchParams({ h, s, img: `../../.live/brand/${capture}.png`, ...(frame ? { frame: '1' } : {}) })}`;
SHOTS.forEach(([name, h, s, capture, frame], i) => {
  render(page(h, s, capture, frame), 1280, 800, join(STORE, 'firefox', `${name}.png`));
  if (i < 5) render(page(h, s, capture, frame), 1280, 800, join(STORE, 'chrome-and-edge', `${name}.png`));
});
for (const [locale, shots] of Object.entries(LOCALIZED)) {
  shots.forEach(([h, s, capture], i) => {
    const [name, , , global, frame] = SHOTS[i];
    render(page(h, s, capture ?? global, frame), 1280, 800, join(STORE, 'chrome-and-edge', locale, `${name}.png`));
  });
}
render('banner.html', 1400, 560, join(STORE, 'chrome-and-edge/marquee-1400x560.png'));
render('tile.html', 440, 280, join(STORE, 'chrome-and-edge/small-tile-440x280.png'));
render('banner.html', 1280, 640, join(STORE, 'github-social-preview.png'));
render('banner.html', 1280, 640, join(ROOT, 'assets/social-preview.png'));
render('banner.html', 1400, 560, join(ROOT, 'assets/banner.jpg'), 2);
rmSync(TMP, { recursive: true, force: true });
