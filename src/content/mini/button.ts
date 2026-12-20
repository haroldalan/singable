// The mini player's button, in place of Spotify's own Miniplayer button (live since 2026-12-21).
// Spotify's window shows a cover and keeps its controls for a hovering pointer; ours replaces it
// everywhere, except for a video, which only Spotify's can show: there the button opens Spotify's.
import { MINI_ICON, fullScreenButton, isSpotifyMiniButton, videoPlaying } from './player';
import { isOurWindow, pipApi, type MiniPlayer } from './window';

/** How long Spotify's page is given to put its window away before ours opens. */
const REPLACE_MS = 150;

type Messages = (key: 'miniOpen' | 'miniClose') => string;

/** The button's icon, Spotify's own sign for its Miniplayer. */
function miniIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of MINI_ICON) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

export function installMiniButton(mini: MiniPlayer, t: Messages, signal: AbortSignal): HTMLButtonElement {
  const pip = pipApi();
  /** A window of Spotify's open (its Miniplayer: one window at a time for the page). */
  const theirWindow = () => {
    const w = pip?.window;
    return w && !isOurWindow(w) ? w : null;
  };
  /** A video playing, in the page or moved into Spotify's window (it takes the video with it). */
  const video = () => {
    const theirs = theirWindow();
    return videoPlaying() || (!!theirs && videoPlaying(theirs.document));
  };
  let handingOver = false;
  const press = () => {
    if (mini.isOpen) return mini.close();
    const theirs = theirWindow();
    const playing = video();
    // Spotify's window showing the video: the button closes it.
    if (theirs && playing) return theirs.close();
    const spotifys = document.querySelector<HTMLElement>('[data-testid="pip-toggle-button"]');
    if (playing && spotifys && !theirs) {
      // This click opens it (the browser asks for one): Spotify's button, pressed in our place.
      handingOver = true;
      try { spotifys.click(); } finally { handingOver = false; }
      return;
    }
    if (theirs) {
      // Spotify's window, with no video in it: ours takes its place. Closed first, and ours a moment
      // later (the click still counts): opened over it, Spotify's page takes ours for its own and
      // keeps its next video "in the Miniplayer", out of the page (seen 2026-12-21).
      theirs.close();
      setTimeout(() => void mini.toggle(), REPLACE_MS);
      return;
    }
    void mini.toggle();
  };

  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.skMini = '';
  button.append(miniIcon());
  let shown = '';
  const label = () => {
    const open = mini.isOpen || (!!theirWindow() && video());
    const text = open ? t('miniClose') : t('miniOpen');
    if (shown === `${open}${text}`) return;
    shown = `${open}${text}`;
    button.setAttribute('aria-label', text);
    button.title = `${text} (${/Mac/i.test(navigator.platform) ? '⌥⇧M' : 'Alt+Shift+M'})`;
    button.setAttribute('aria-pressed', String(open));
    button.style.color = open ? '#1ed760' : '';
  };
  label();
  mini.onToggle(label);
  pip?.addEventListener('enter', (e) => {
    label();
    // Spotify moves its video into its window just after opening it.
    setTimeout(label, 300);
    (e as Event & { window: Window }).window.addEventListener('pagehide', () => setTimeout(label), { once: true });
  }, { signal });
  button.addEventListener('click', press, { signal });

  // Spotify's own button hides while ours is there: one button, in its place.
  const hideTheirs = document.createElement('style');
  hideTheirs.textContent = '[data-testid="pip-toggle-button"]{display:none!important}';
  const place = () => {
    label();
    const fs = fullScreenButton();
    if (!fs || !pip || (button.isConnected && button.nextElementSibling === fs)) return;
    // Spotify's own look for a button there: its classes, taken from the full screen button.
    button.className = fs.className;
    fs.before(button);
    if (!hideTheirs.isConnected) document.head.append(hideTheirs);
  };
  // Spotify's other ways into its window ("Open in Miniplayer" in the Now Playing view, its bar
  // button if shown): with no video playing, ours opens instead.
  document.addEventListener('click', (e) => {
    if (handingOver || !button.isConnected) return;
    const b = (e.target as Element | null)?.closest?.('button');
    if (!b || b === button || !isSpotifyMiniButton(b) || video()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    press();
  }, { capture: true, signal });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat) return;
    // Typing (Spotify's search): on a Mac the keys write "Â" there.
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName))) return;
    e.preventDefault();
    press();
  }, { signal });
  const timer = setInterval(place, 1000);
  signal.addEventListener('abort', () => { clearInterval(timer); button.remove(); hideTheirs.remove(); mini.close(); });
  place();
  return button;
}
