// @vitest-environment happy-dom
// The mini player reading Spotify's player bar (src/content/mini/player.ts), on the bar's markup
// as recorded live: a song, an ad, and nothing at all.
import { describe, expect, it } from 'vitest';
import { MINI_ICON, isSpotifyMiniButton, press, readBar, videoPlaying } from '../../src/content/mini/player';

const controls = (o: { prevOff?: boolean; nextOff?: boolean } = {}) => `
  <button data-testid="control-button-skip-back" ${o.prevOff ? 'disabled' : ''}>Previous</button>
  <button data-testid="control-button-playpause">Pause</button>
  <button data-testid="control-button-skip-forward" ${o.nextOff ? 'disabled' : ''}>Next</button>`;
const range = (value: number, max: number) => `<div data-testid="playback-progressbar"><input type="range" min="0" max="${max}" value="${value}"></div>`;

const SONG = `<footer><div data-testid="now-playing-bar"><div>
  <div><button data-testid="cover-art-button"><img data-testid="cover-art-image" src="https://i.scdn.co/image/x"></button>
  <div><div><span><span><a data-testid="context-item-link" href="/album/abc">Song title</a></span></span></div>
  <div><a href="/artist/1">First Artist</a>, <a href="/artist/2">Second Artist</a></div></div></div>
  <button aria-label="Add to Liked Songs" aria-checked="false">+</button></div>
  ${controls()}<button data-testid="control-button-repeat" aria-checked="false">repeat</button>${range(72000, 204000)}
</div></footer>`;

const AD = `<footer><div data-testid="now-playing-bar"><div>
  <a data-testid="ad-link" href="/episode/e1">Some Podcast</a>
  <a data-testid="context-item-info-ad-subtitle" href="/episode/e1">Advertisement • 1 of 2</a>
  <button data-testid="button-like-ad">like</button></div>
  ${controls({ prevOff: true, nextOff: true })}${range(6000, 30000)}
</div></footer>`;

// A podcast episode, as the bar showed one live (2026-12-20): a widget of its own ("-v2"), the
// show's link for a byline, and 15 seconds back and forward beside previous and next.
const EPISODE = `<footer><div data-testid="now-playing-bar"><div data-testid="now-playing-widget-v2">
  <img data-testid="cover-art-image" src="https://i.scdn.co/image/e">
  <div><a data-testid="context-item-link" href="/episode/ep1">An episode</a></div>
  <div data-testid="now-playing-widget-v2-byline"><a href="/show/s1">A Show</a></div>
  <button aria-label="Add to Your Episodes" aria-checked="false">+</button></div>
  <button data-testid="control-button-seek-back-15" aria-label="Skip back 15 seconds">b</button>
  ${controls()}
  <button data-testid="control-button-seek-forward-15" aria-label="Skip forward 15 seconds">f</button>
  ${range(5000, 7572000)}
</div></footer>`;

describe('mini player: reading Spotify’s player bar', () => {
  it('reads a podcast episode: its show, its 15 second skips, and Spotify’s words for saving it', () => {
    document.body.innerHTML = EPISODE;
    const b = readBar(document);
    expect(b).toMatchObject({ isTrack: false, title: 'An episode', subtitle: 'A Show', likeLabel: 'Add to Your Episodes' });
    expect(b.skipLabels).toEqual({ back: 'Skip back 15 seconds', fwd: 'Skip forward 15 seconds' });
    expect(b.can).toMatchObject({ back15: true, fwd15: true });
    let pressed = '';
    document.querySelector('[data-testid="control-button-seek-forward-15"]')!.addEventListener('click', () => { pressed = 'fwd15'; });
    expect(press('fwd15', document)).toBe(true);
    expect(pressed).toBe('fwd15');
  });

  it('reads a song: title, artists, cover, place, its buttons and whether it is liked', () => {
    document.body.innerHTML = SONG;
    const b = readBar(document);
    expect(b).toMatchObject({ empty: false, isTrack: true, title: 'Song title', subtitle: 'First Artist, Second Artist', positionMs: 72000, durationMs: 204000, liked: false });
    expect(b.can).toEqual({ play: true, prev: true, next: true, seek: true, like: true, back15: false, fwd15: false });
    expect(b).toMatchObject({ skipLabels: null, likeLabel: 'Add to Liked Songs' });
  });

  it('reads an ad as an ad (not as nothing playing), with what Spotify allows during it', () => {
    document.body.innerHTML = AD;
    const b = readBar(document);
    expect(b).toMatchObject({ empty: false, isTrack: false, title: 'Some Podcast', subtitle: 'Advertisement • 1 of 2', durationMs: 30000 });
    expect(b.can).toMatchObject({ play: true, prev: false, next: false });
    // Nothing to like: the ad's own like button isn't Liked Songs.
    expect(b.liked).toBeNull();
    expect(press('next', document)).toBe(false);
  });

  it('reads the place from the drawn bar (smooth) before the slider (5 s steps on another device)', () => {
    document.body.innerHTML = SONG.replace('<input', '<div><div style="--progress-bar-transform: 42.5%;"></div></div><input');
    expect(readBar(document).positionMs).toBe(Math.round(0.425 * 204000));
    document.body.innerHTML = SONG;
    expect(readBar(document).positionMs).toBe(72000);
  });

  it('knows the music plays on another device by Spotify’s green bar', () => {
    document.body.innerHTML = SONG;
    expect(readBar(document).remote).toBe(false);
    const bar = document.querySelector('[data-testid="now-playing-bar"]')!;
    bar.insertAdjacentHTML('beforeend', '<div class="x encore-bright-accent-set"><button><span aria-live="polite">Playing on Web Player (Chrome)</span></button></div>');
    expect(readBar(document).remote).toBe(true);
  });

  it('reads an empty player bar as nothing playing', () => {
    document.body.innerHTML = `<div data-testid="now-playing-bar">${controls({ prevOff: true, nextOff: true })}</div>`;
    expect(readBar(document)).toMatchObject({ empty: true, isTrack: false });
  });

  it('likes only: a song already in Liked Songs is left alone', () => {
    document.body.innerHTML = SONG;
    let clicks = 0;
    const like = document.querySelector('[aria-label="Add to Liked Songs"]')!;
    like.addEventListener('click', () => clicks++);
    expect(press('like', document)).toBe(true);
    like.setAttribute('aria-checked', 'true');
    expect(press('like', document)).toBe(false);
    expect(clicks).toBe(1);
  });
});

// Spotify's own Miniplayer (live since 2026-12-21): its buttons, known by their sign, and a video
// playing, which only its window can show.
describe("Spotify's Miniplayer buttons, and video", () => {
  const sign = (paths: string[]) => `<svg viewBox="0 0 16 16">${paths.map((d) => `<path d="${d}"></path>`).join('')}</svg>`;
  const button = (inner: string, attrs = '') => {
    document.body.innerHTML = `<button ${attrs}>${inner}</button>`;
    return document.querySelector('button')!;
  };
  it('knows the bar button by its test id, and any button by the sign', () => {
    expect(isSpotifyMiniButton(button('', 'data-testid="pip-toggle-button"'))).toBe(true);
    expect(isSpotifyMiniButton(button(`${sign(MINI_ICON)}<span>Open in Miniplayer</span>`))).toBe(true);
    expect(isSpotifyMiniButton(button(sign(['M0 0h16v16H0z'])))).toBe(false);
    expect(isSpotifyMiniButton(button(sign(MINI_ICON.slice(0, 1))))).toBe(false);
    expect(isSpotifyMiniButton(button('Lyrics', 'data-testid="lyrics-button"'))).toBe(false);
  });
  const video = (o: { loop?: boolean; width?: number }) => {
    const v = document.createElement('video');
    v.loop = !!o.loop;
    Object.defineProperty(v, 'videoWidth', { value: o.width ?? 0 });
    document.body.append(v);
  };
  it('a video podcast or music video is a video; a Canvas and an empty player are not', () => {
    document.body.innerHTML = '';
    expect(videoPlaying()).toBe(false);
    video({ loop: true, width: 1080 }); // a song's Canvas
    expect(videoPlaying()).toBe(false);
    video({ width: 0 }); // not loaded
    expect(videoPlaying()).toBe(false);
    video({ width: 1920 }); // a video episode, paused or playing
    expect(videoPlaying()).toBe(true);
  });
});
