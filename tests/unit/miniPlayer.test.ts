// @vitest-environment happy-dom
// The mini player reading Spotify's player bar (src/content/mini/player.ts), on the bar's markup
// as recorded live: a song, an ad, and nothing at all.
import { describe, expect, it } from 'vitest';
import { press, readBar } from '../../src/content/mini/player';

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

describe('mini player: reading Spotify’s player bar', () => {
  it('reads a song: title, artists, cover, place, its buttons and whether it is liked', () => {
    document.body.innerHTML = SONG;
    const b = readBar(document);
    expect(b).toMatchObject({ empty: false, isTrack: true, title: 'Song title', subtitle: 'First Artist, Second Artist', positionMs: 72000, durationMs: 204000, liked: false });
    expect(b.can).toEqual({ play: true, prev: true, next: true, seek: true, like: true });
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
