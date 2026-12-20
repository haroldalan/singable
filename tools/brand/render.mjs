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

// The store screenshots, in upload order (docs/store-listing.md), on hero.html: each a real
// capture of Singable on Spotify (tools/brand/capture.mjs, in .live/brand/ with its song's
// colours beside it), in that song's colours. *Words* are lit; | breaks a headline. The card
// turns the lit line's original into what Singable shows ([from, to], its arrow's words per
// language in ARROW). Localized: the Chrome Web Store's sets of five (shown before the global
// ones to visitors in that language), the captures' translation lines in that language. Not
// checked by native speakers.
const FOOT = {
  en: '*Free* · open source · Spotify Free & Premium',
  id: '*Gratis* · open source · Spotify Free & Premium',
  es: '*Gratis* · código abierto · Spotify Free y Premium',
  pt_BR: '*Grátis* · código aberto · Spotify Free e Premium',
};
const SUNG = { en: 'AS IT’S SUNG', id: 'CARA DINYANYIKAN', es: 'COMO SE CANTA', pt_BR: 'COMO SE CANTA' };
const SHOTS = [
  { file: 'screenshot-1-korean-romanized', capture: 'kpop-hero', icons: 'Aa,가,♪', card: ['바닥을 뚫고', 'badageul ttulko'],
    en: ['Sing every|*word.*', 'K-pop romanized the way it’s sung, with the Hangul beneath, right inside Spotify.', 'Romanized as it’s sung|Hangul beneath every line|Word by word, on the beat'],
    id: ['Nyanyikan|*setiap kata.*', 'Lirik K-pop dalam huruf Latin sesuai cara dinyanyikan, dengan Hangul di bawahnya, langsung di Spotify.', 'Romanisasi sesuai bunyinya|Hangul di bawah tiap baris|Kata demi kata, pas dengan lagunya'],
    es: ['Canta cada|*palabra.*', 'El K-pop romanizado como se canta, con el hangul debajo, dentro de Spotify.', 'Romanizado como suena|El hangul en cada línea|Palabra por palabra, al ritmo'],
    pt_BR: ['Cante cada|*palavra.*', 'K-pop romanizado do jeito que se canta, com o hangul embaixo, dentro do Spotify.', 'Romanizado como soa|O hangul em cada linha|Palavra por palavra, no ritmo'] },
  { file: 'screenshot-2-kpop-three-lines', capture: 'kpop-three', icons: 'Aa,가,✦', localCapture: true, card: 'meaning',
    en: ['Han/Rom/Eng,|*one switch away.*', 'How it sounds, the Hangul and what it means: every line, like a fan-made lyric video.', 'How it sounds|The Hangul|What it means'],
    id: ['Han/Rom/Indo,|*satu klik saja.*', 'Bunyinya, Hangulnya, dan artinya: di setiap baris, seperti video lirik buatan fans.', 'Bunyinya|Hangulnya|Artinya'],
    es: ['Las tres líneas,|*con un clic.*', 'Cómo suena, el hangul y qué significa: en cada línea, como un video de letras hecho por fans.', 'Cómo suena|El hangul|Qué significa'],
    pt_BR: ['As três linhas,|*com um clique.*', 'Como soa, o hangul e o que significa: em cada linha, como num vídeo de letra feito por fãs.', 'Como soa|O hangul|O que significa'] },
  { file: 'screenshot-3-your-language', capture: 'kpop-translated', icons: 'Aa,✦,가', localCapture: true, card: 'translation',
    en: ['In your|*language.*', 'Not only English: every line translated, into Indonesian here, or over 130 languages. Written by AI in 20 of them.', 'Indonesian, Spanish, Portuguese…|More natural AI translations|The Hangul beneath'],
    id: ['Dalam bahasamu,|*bukan hanya Inggris.*', 'Tiap baris diterjemahkan ke bahasa Indonesia, atau lebih dari 130 bahasa. Terjemahan AI untuk 20 bahasa.', 'Indonesia dan 130+ bahasa|Terjemahan AI yang lebih alami|Hangul di bawahnya'],
    es: ['En tu idioma,|*no solo en inglés.*', 'Cada línea traducida al español, o a más de 130 idiomas. Con IA en 20 de ellos.', 'Español y más de 130 idiomas|Traducciones con IA más naturales|El hangul debajo'],
    pt_BR: ['No seu idioma,|*não só em inglês.*', 'Cada linha traduzida para o português, ou para mais de 130 idiomas. Com IA em 20 deles.', 'Português e mais de 130 idiomas|Traduções com IA mais naturais|O hangul embaixo'] },
  { file: 'screenshot-4-jpop', capture: 'jpop', icons: 'Aa,あ,♪', card: ['そう 淡々と', 'sou tantan to'],
    en: ['J-pop and anime,|*as they’re sung.*', 'Japanese read the way it’s sung: は as “wa”, not “ha”, with the kana and kanji beneath.', 'Romaji as it’s sung|Kana and kanji beneath|Word by word, on the beat'],
    id: ['J-pop dan anime,|*sesuai cara dinyanyikan.*', 'Bahasa Jepang dibaca sesuai cara dinyanyikan: は dibaca “wa”, bukan “ha”.', 'Romaji sesuai bunyinya|Kana dan kanji di bawahnya|Kata demi kata, pas dengan lagunya'],
    es: ['J-pop y anime,|*como se cantan.*', 'El japonés leído como se canta: は suena “wa”, no “ha”, con el kana y el kanji debajo.', 'Romaji como suena|Kana y kanji debajo|Palabra por palabra, al ritmo'],
    pt_BR: ['J-pop e anime,|*do jeito que se canta.*', 'O japonês lido do jeito que se canta: は soa “wa”, não “ha”, com o kana e o kanji embaixo.', 'Romaji como soa|Kana e kanji embaixo|Palavra por palavra, no ritmo'] },
  { file: 'screenshot-5-every-script', capture: 'tamil', icons: 'Aa,அ,✦', localCapture: true, card: ['உனை காணணுமே', 'unai kaananume'],
    en: ['Tamil, Hindi|*and every script.*', 'Indian songs romanized, in their own script and translated. Chinese, Thai, Arabic and more too.', 'Tamil, Hindi, Telugu, Punjabi…|In their own script|In your language'],
    id: ['Tamil, Hindi,|*dan aksara lain.*', 'Lagu India dalam huruf Latin, aksara aslinya, dan terjemahannya. Juga Mandarin, Thai, Arab, dan lainnya.', 'Tamil, Hindi, Telugu, Punjabi…|Dalam aksara aslinya|Dalam bahasamu'],
    es: ['Tamil, hindi y|*todas las escrituras.*', 'Canciones indias romanizadas, en su escritura y traducidas. También chino, tailandés, árabe y más.', 'Tamil, hindi, telugu, panyabí…|En su propia escritura|En tu idioma'],
    pt_BR: ['Tâmil, hindi e|*todas as escritas.*', 'Músicas indianas romanizadas, na escrita original e traduzidas. Também chinês, tailandês, árabe e mais.', 'Tâmil, hindi, télugo, panjabi…|Na escrita original|No seu idioma'] },
  // Firefox only (its add-ons site has one set, in English).
  { file: 'screenshot-6-original-script', capture: 'hindi-restored', icons: 'अ,✓,Aa', card: ['chain bhi mera dard bhi', 'चैन भी मेरा दर्द भी'], arrow: 'BACK IN DEVANAGARI',
    en: ['Your songs in|*their own script.*', 'When Spotify shows a Hindi song in English letters, Singable brings the Devanagari back.', 'Hindi, Tamil, Punjabi and more|Checked line by line|Romanized beneath, if you like'] },
  { file: 'screenshot-7-found-lyrics', capture: 'found', icons: '♪,✦,↺', card: ['Lyrics aren’t available', 'Found, and synced'], arrow: 'FOUND FOR YOU',
    en: ['Lyrics Spotify|*doesn’t have.*', 'When Spotify has none, Singable finds them and shows them right in Spotify’s lyrics.', 'Synced to the song|In Spotify’s own lyrics view|One click back to Spotify’s own'] },
];
const ARROW = {
  meaning: { en: 'WHAT IT MEANS', id: 'ARTINYA', es: 'QUÉ SIGNIFICA', pt_BR: 'O QUE SIGNIFICA' },
  translation: { en: 'IN INDONESIAN', id: 'DALAM BAHASA INDONESIA', es: 'EN ESPAÑOL', pt_BR: 'EM PORTUGUÊS' },
};
const CAPTURE_LANG = { en: 'en', id: 'id', es: 'es', pt_BR: 'pt' };
const capture = (name) => JSON.parse(readFileSync(join(ROOT, '.live/brand', `${name}.json`), 'utf8'));
function shotPage(shot, locale) {
  const name = shot.localCapture ? `${shot.capture}-${CAPTURE_LANG[locale] === 'en' && shot.capture === 'kpop-translated' ? 'id' : CAPTURE_LANG[locale]}` : shot.capture;
  const info = capture(name);
  const [h, s, chips] = shot[locale];
  let [from, to] = Array.isArray(shot.card) ? shot.card : [];
  let arrow = shot.arrow ?? SUNG[locale];
  if (shot.card === 'meaning') {
    // The line's own English tag ("Are you ready?") left out of both sides: the card stays short.
    from = info.slots.c.replace(/\s*Are you ready\?$/, '');
    to = info.slots.b.replace(/[,.]?\s*(are you ready|apakah kamu siap|¿estás listo|você está pronto)\?$/i, '').replace(/[,.]$/, '');
    arrow = ARROW.meaning[locale];
  }
  if (shot.card === 'translation') { from = info.slots.c; to = info.slots.a; arrow = ARROW.translation[locale]; }
  const q = { img: `../../.live/brand/${name}.png`, h, s, chips, icons: shot.icons, foot: FOOT[locale], base: info.base, glow: info.glow, ...(from ? { from, to, arrow } : {}) };
  return `hero.html#${new URLSearchParams(q).toString().replace(/\+/g, '%20')}`;
}
// The mini player's screenshot, on mini.html: two real shapes of the window
// (tools/brand/capture-mini.mjs, in .live/brand/mini-*.png, its song's colours in mini.json), the
// same captures in every language (romanized with the Hangul beneath: no translation line).
const MINI = {
  file: 'screenshot-mini-player', icons: '⧉,↔,♥',
  en: ['Keep singing,|*on top of everything.*', 'The mini player keeps every line beside you while you work, read or play, in any shape, down to a thin strip.', 'Stays on top of every window|Any shape, down to a strip|Play, skip and like from it'],
  id: ['Tetap bernyanyi,|*di atas jendela lain.*', 'Pemutar mini menjaga setiap baris tetap terlihat saat kamu kerja, baca, atau main game, dalam bentuk apa saja, sampai strip tipis.', 'Selalu di atas jendela lain|Bentuk bebas, sampai strip tipis|Putar, lewati, dan suka dari sana'],
  es: ['Sigue cantando,|*encima de todo.*', 'El minirreproductor deja cada línea a la vista mientras trabajas, lees o juegas, de cualquier forma, hasta una franja fina.', 'Siempre encima de tus ventanas|De cualquier forma, hasta una franja|Reproduce, salta y dale me gusta'],
  pt_BR: ['Continue cantando,|*por cima de tudo.*', 'O miniplayer deixa cada linha à vista enquanto você trabalha, lê ou joga, em qualquer formato, até uma faixa fina.', 'Sempre por cima das janelas|Qualquer formato, até uma faixa|Toque, pule e curta dali'],
};
function miniPage(locale, bare = false) {
  const info = capture('mini');
  const [h, s, chips] = MINI[locale] ?? MINI.en;
  const q = { h, s, chips, icons: MINI.icons, foot: FOOT[locale] ?? FOOT.en, base: info.ground, glow: info.mark,
    wide: '../../.live/brand/mini-wide.png', strip: '../../.live/brand/mini-strip.png', ...(bare ? { bare: 1 } : {}) };
  return `mini.html#${new URLSearchParams(q).toString().replace(/\+/g, '%20')}`;
}
// The README's pictures: each capture in a browser window on its song's colours (showcase.html),
// no words. `node tools/brand/render.mjs readme` makes these alone. The GIFs are made by
// tools/brand/gif.mjs, the popup by the harness (ctl popupShot), separately.
/** The banner's sizes and the tile (`node tools/brand/render.mjs wide` renders only these). */
function wide() {
  render('banner.html', 1400, 560, join(STORE, 'chrome-and-edge/marquee-1400x560.png'));
  render('tile.html', 440, 280, join(STORE, 'chrome-and-edge/small-tile-440x280.png'));
  render('banner.html', 1280, 640, join(STORE, 'github-social-preview.png'));
  render('banner.html', 1280, 640, join(ROOT, 'assets/social-preview.png'));
  render('banner.html', 1400, 560, join(ROOT, 'assets/banner.jpg'), 2);
}
if (process.argv[2] === 'wide') { wide(); rmSync(TMP, { recursive: true, force: true }); process.exit(0); }
const README_SHOTS = [
  ['romanized-korean', 'kpop-hero'], ['all-three-lines', 'kpop-three-en'], ['translated', 'kpop-translated-id'],
  ['other-scripts', 'tamil-en'], ['original-script', 'hindi-restored'], ['found-lyrics', 'found'], ['no-lyrics', 'no-lyrics'],
];
// ONLY=<screenshot file name>: that store screenshot alone, in every language and folder it goes to.
const ONLY = process.env.ONLY;
for (const [file, name] of ONLY ? [] : README_SHOTS) {
  const info = capture(name);
  const q = new URLSearchParams({ img: `../../.live/brand/${name}.png`, base: info.base, glow: info.glow }).toString().replace(/\+/g, '%20');
  render(`showcase.html#${q}`, 1600, 960, join(ROOT, 'assets', `${file}.jpg`));
}
if (!ONLY || ONLY === MINI.file) render(miniPage('en', true), 1280, 800, join(ROOT, 'assets/mini-player.jpg'), 2);
if (process.argv[2] === 'readme') { rmSync(TMP, { recursive: true, force: true }); process.exit(0); }
for (const [i, shot] of SHOTS.entries()) {
  if (ONLY && shot.file !== ONLY) continue;
  render(shotPage(shot, 'en'), 1280, 800, join(STORE, 'firefox', `${shot.file}.png`));
  if (i < 5) render(shotPage(shot, 'en'), 1280, 800, join(STORE, 'chrome-and-edge', `${shot.file}.png`));
}
if (!ONLY || ONLY === MINI.file) {
  render(miniPage('en'), 1280, 800, join(STORE, 'firefox', `${MINI.file}.png`));
  for (const locale of ['en', 'id', 'es', 'pt_BR']) render(miniPage(locale), 1280, 800, join(STORE, 'chrome-and-edge', locale === 'en' ? '' : locale, `${MINI.file}.png`));
}
for (const locale of ['id', 'es', 'pt_BR']) {
  for (const shot of SHOTS.slice(0, 5)) if (!ONLY || shot.file === ONLY) render(shotPage(shot, locale), 1280, 800, join(STORE, 'chrome-and-edge', locale, `${shot.file}.png`));
}
if (!ONLY) wide();
rmSync(TMP, { recursive: true, force: true });
