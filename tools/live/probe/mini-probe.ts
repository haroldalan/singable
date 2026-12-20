// A probe of the mini player's button and window, for a Spotify tab in an ordinary Chrome (where
// Spotify's own Miniplayer shows: it hides itself from automated browsers). Built by
// tools/live/probe/build.mjs into one script that a tab can run; made-up lines, no lyrics source.
import { installMiniButton } from '../../../src/content/mini/button';
import { MiniPlayer } from '../../../src/content/mini/window';

const w = window as unknown as { __skProbe?: { abort(): void } };
w.__skProbe?.abort();
const life = new AbortController();
const LINES = ['First made-up line of the probe', 'Second made-up line, a little longer', 'Third', 'Fourth made-up line', 'Fifth and last'];
const clockMs = () => {
  const r = document.querySelector<HTMLInputElement>('[data-testid="playback-progressbar"] input[type="range"]');
  return r ? Number(r.value) : 0;
};
const mini = new MiniPlayer({
  lyrics: () => ({ key: 'probe', lines: LINES.map((main) => ({ main, under: [] })), starts: LINES.map((_, i) => i * 4000), words: null }),
  notice: () => null,
  palette: () => null,
  clock: () => ({ ms: clockMs(), playing: document.querySelector('[data-testid="control-button-playpause"]')?.getAttribute('aria-label') === 'Pause' }),
  sung: () => {},
  lead: 0,
  pick: () => {},
});
const button = installMiniButton(mini, (k) => (k === 'miniOpen' ? 'Open mini player' : 'Close mini player'), life.signal);
w.__skProbe = { abort: () => life.abort() };
(window as unknown as { __skProbeState: () => unknown }).__skProbeState = () => {
  const pip = (window as unknown as { documentPictureInPicture?: { window: Window | null } }).documentPictureInPicture;
  const theirs = document.querySelector<HTMLElement>('[data-testid="pip-toggle-button"]');
  return {
    ours: mini.isOpen,
    window: pip?.window ? { title: pip.window.document.title, size: [pip.window.innerWidth, pip.window.innerHeight] } : null,
    button: { placed: button.isConnected, label: button.getAttribute('aria-label'), pressed: button.getAttribute('aria-pressed'), next: (button.nextElementSibling as HTMLElement | null)?.getAttribute('aria-label') },
    theirs: theirs ? { label: theirs.getAttribute('aria-label'), shown: getComputedStyle(theirs).display !== 'none' } : null,
    video: [...document.querySelectorAll('video')].some((v) => !v.loop && v.videoWidth > 0),
  };
};
