// Singable's promo video: the scenes tools/brand/video.mjs recorded (.live/video/<scene>.mp4),
// each laid into a browser window on a card in its song's colours (promo.html) with a line about
// what it shows, between a title card and an end card, crossfaded, 1920 × 1080 at 30 fps, silent
// (a song's audio would be claimed on YouTube; add a track from YouTube's Audio Library there).
//   node tools/brand/promo.mjs [out.mp4]     (default .live/video/singable-promo.mp4)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');
const VID = join(ROOT, '.live/video');
const TMP = join(VID, 'parts');
const out = process.argv[2] ?? join(VID, 'singable-promo.mp4');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FADE = 0.4;
const colours = (scene) => JSON.parse(readFileSync(join(VID, `${scene}.json`), 'utf8'));
const hero = colours('hero');

// [card, seconds, {scene, from}] in order. h: the headline (*words* lit); s: the line under it.
const PARTS = [
  { kind: 'title', t: 3.2, c: hero, h: 'Sing along to *K-pop* on Spotify.', s: 'Every line romanized, in its own script and in your language.' },
  { scene: 'hero', from: 0, t: 5.0, h: 'Sing *every word.*', s: 'K-pop romanized the way it’s sung, filling in as it’s sung.' },
  { scene: 'hero', from: 5.0, t: 7.5, h: 'Romanized, translated or *the original.*', s: 'One click, right on Spotify’s lyrics.' },
  { scene: 'three', from: 0, t: 8.0, h: 'Han/Rom/Eng, *all at once.*', s: 'How it sounds, the Hangul and what it means, on every line.' },
  { scene: 'language', from: 0, t: 7.4, h: 'In *your* language.', s: 'Indonesian here: or Spanish, Portuguese and over 130 more.' },
  { scene: 'jpop', from: 0, t: 7.4, h: 'J-pop and anime, *as they’re sung.*', s: 'Japanese read word by word, the way it’s pronounced.' },
  { scene: 'tamil', from: 0, t: 7.4, h: 'Tamil, Hindi and *every script.*', s: 'Romanized, in its own script and in your language.' },
  { scene: 'hindi', from: 0, t: 6.4, h: 'Your songs in *their own script.*', s: 'When Spotify shows Hindi in English letters, the Devanagari comes back.' },
  { scene: 'found', from: 0, t: 6.4, h: 'Lyrics Spotify *doesn’t have.*', s: 'Found and synced, right in Spotify’s lyrics.' },
  { kind: 'popup', t: 4.2, c: hero, img: '../../.live/brand/popup-new.png', h: 'All in *one click.*', s: 'Modes, your language and Word by word, in Singable’s button in the toolbar.' },
  { kind: 'end', t: 4.6, c: hero, h: 'Free. Open source. *No account.*', s: 'For Spotify’s web player in Chrome, Edge and Firefox.', f: 'Singable, formerly Spotify Karaoke' },
];

rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
function card(p, file) {
  const c = p.c ?? colours(p.scene);
  const q = new URLSearchParams({ kind: p.kind ?? 'scene', h: p.h, s: p.s ?? '', f: p.f ?? '', base: c.base, glow: c.glow, ...(p.img ? { img: p.img } : {}) });
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1920,1080',
    `--screenshot=${file}`, `file://${join(HERE, 'promo.html')}#${q.toString().replace(/\+/g, '%20')}`], { stdio: 'ignore' });
}
// The page's rounded bottom corners, as a mask for the recording.
const mask = join(TMP, 'mask.png');
execFileSync('python3', ['-c', `from PIL import Image, ImageDraw
m = Image.new('L', (1440, 736), 0); d = ImageDraw.Draw(m)
d.rounded_rectangle((0, -40, 1439, 735), radius=18, fill=255); m.save(${JSON.stringify(mask)})`]);

const segs = PARTS.map((p, i) => {
  const png = join(TMP, `card-${i}.png`);
  const seg = join(TMP, `seg-${i}.mp4`);
  card(p, png);
  const enc = ['-r', '30', '-c:v', 'libx264', '-crf', '16', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-an', seg];
  if (p.scene) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-t', String(p.t), '-i', png, '-ss', String(p.from), '-t', String(p.t), '-i', join(VID, `${p.scene}.mp4`), '-i', mask,
      '-filter_complex', `[1:v]scale=1440:736,format=rgba[v];[2:v]format=gray[m];[v][m]alphamerge[vm];[0:v][vm]overlay=240:276:eof_action=repeat,format=yuv420p`,
      '-t', String(p.t), ...enc]);
  } else {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-t', String(p.t), '-i', png, '-vf', 'format=yuv420p', ...enc]);
  }
  return { seg, t: p.t };
});

// Crossfade them in one pass, with a silent audio track (some players expect one).
const inputs = segs.flatMap((s) => ['-i', s.seg]);
let graph = ''; let last = '[0:v]'; let at = 0;
segs.slice(1).forEach((s, i) => {
  at += segs[i].t - FADE;
  const label = `[x${i + 1}]`;
  graph += `${last}[${i + 1}:v]xfade=transition=fade:duration=${FADE}:offset=${at.toFixed(3)}${label};`;
  last = label;
});
const total = segs.reduce((a, s) => a + s.t, 0) - FADE * (segs.length - 1);
mkdirSync(dirname(out), { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
  '-filter_complex', graph.slice(0, -1).replace(/\[x\d+\]$/, '[v]'), '-map', '[v]', '-map', `${segs.length}:a`,
  '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '128k', '-shortest', out]);
console.log(out, `${total.toFixed(1)} s`, execFileSync('du', ['-h', out]).toString().split('\t')[0]);
