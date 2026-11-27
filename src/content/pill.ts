// The on-page controls, in their own shadow root. The host goes inside the element holding
// Spotify's lyrics view (body when there is none), as a zero-size, absolutely placed box that
// takes no part in the view's layout: Spotify opens the view with a view transition that
// draws the view as one layer above the rest of the page, so controls outside it would show
// only once the animation ends. Inside, they arrive (and leave) with the view.
// - the mode switcher (Original / Romanized / Translated): 3.1.6's capsule, centred 12 px
//   under Spotify's lyrics header, shown only while the lyrics view is open, offering only
//   the modes that change something for the song;
// - in the same spot, the actions for a song nothing was found for (Search again / Add to
//   LRCLIB), under Spotify's own "no lyrics" message rather than repeating it.
// Spotify's font comes from its page (@font-face applies inside shadow roots).
import type { Mode } from '../shared/types';
import { t, type MessageKey } from '../shared/i18n';
import type { Anchor } from './view';
import { LINE_SELECTOR, viewScroller } from './decorate';

const FONT = `SpotifyMixUI, CircularSp, "Circular Std", system-ui, -apple-system, "Segoe UI", sans-serif`;

const CSS = `
:host { all: initial; position: absolute; top: 0; left: 0; width: 0; height: 0; z-index: 2147483000; }
.slot {
  /* The host is zero-size: the slot takes its own width (at most the view's, set in place()),
     or its text would wrap a word to a line and run past the bottom of the view. */
  position: absolute; z-index: 2147483000; transform: translateX(-50%); width: max-content;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  font-family: ${FONT}; pointer-events: none;
}
.slot[hidden], .capsule[hidden], .actions[hidden], button[hidden] { display: none; }
/* The notice's actions: separate buttons, each on its own backing, never one control that looks
   like a switch whose highlight moves by itself (a user test read it so, 2026-11-27). The
   highlighted one is the suggested next step. */
.actions { pointer-events: auto; display: flex; align-items: center; gap: 8px; }
.actions > button, .actions > a {
  background: rgba(0, 0, 0, .4); -webkit-backdrop-filter: blur(4px) saturate(180%); backdrop-filter: blur(4px) saturate(180%);
  border: 1px solid rgba(255, 255, 255, .15); box-shadow: 0 4px 12px rgba(0, 0, 0, .2);
}
.actions > button:hover, .actions > a:hover { background-color: rgba(0, 0, 0, .6); border-color: rgba(255, 255, 255, .3); }
/* The suggested step stays white with black text: the backing above must not cover it. */
.actions > .primary { background-color: #fff; color: #000; border-color: transparent; }
/* Spotify's own pill buttons, measured on its page (2026-11-28): they grow to 104% on hover over
   0.15 s with its easing, a white one turning #f0f0f0; pressed, back to their size. */
.actions > button, .actions > a {
  transition: background-color .15s cubic-bezier(.3, 0, 0, 1), border-color .15s cubic-bezier(.3, 0, 0, 1),
    color .15s cubic-bezier(.3, 0, 0, 1), transform .15s cubic-bezier(.3, 0, 0, 1);
}
.actions > button:hover, .actions > a:hover { transform: scale(1.04); }
.actions > .primary:hover { background-color: #f0f0f0; color: #000; }
.actions > button:active, .actions > a:active { transform: scale(1); }
.actions > .primary:active { background-color: #d9d9d9; }
.actions > .working, .actions > .working:hover { background-color: rgba(0, 0, 0, .4); color: #fff; transform: none; }
.capsule {
  pointer-events: auto; display: flex; align-items: center; gap: 4px; padding: 6px;
  background: rgba(0, 0, 0, .4); -webkit-backdrop-filter: blur(4px) saturate(180%); backdrop-filter: blur(4px) saturate(180%);
  border: 1px solid rgba(255, 255, 255, .1); border-radius: 32px; box-shadow: 0 4px 12px rgba(0, 0, 0, .2);
  transition: background .2s ease, box-shadow .2s ease;
}
.capsule:hover { background: rgba(0, 0, 0, .6); border-color: rgba(255, 255, 255, .2); }
button, a {
  all: unset; cursor: pointer; box-sizing: border-box; padding: 8px 16px; border-radius: 20px; white-space: nowrap; text-align: center;
  font: 400 14px/1.2 ${FONT}; color: rgba(255, 255, 255, .7);
  transition: color .2s ease, background-color .2s ease, transform .1s ease;
}
button:hover, a:hover { color: #fff; background-color: rgba(255, 255, 255, .1); }
button:active, a:active { transform: scale(.96); }
/* Keyboard focus. In the switcher the focused option is always the selected one (the arrow keys
   select as they move), so the ring goes round the whole switcher, in its own shape: a ring round
   the white option crowded the capsule's edge and read as a stray double outline (2026-11-27).
   The notice's buttons, side by side, each take a ring inside their own shape. */
button:focus-visible, a:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
.primary:focus-visible { outline-color: #000; }
[role="radiogroup"] button:focus-visible { outline: none; }
[role="radiogroup"]:has(:focus-visible) { outline: 2px solid #fff; outline-offset: 2px; }
[aria-checked="true"], .primary { background-color: #fff; color: #000; font-weight: 600; box-shadow: 0 2px 4px rgba(0, 0, 0, .1); }
[aria-checked="true"]:hover, .primary:hover { background-color: #fff; color: #000; }
/* Room for the label in bold: a button keeps its width whether it is the selected one or not.
   The bold copy takes no height and is not shown, nor read out. */
[data-label]::after {
  content: attr(data-label); content: attr(data-label) / "";
  display: block; height: 0; overflow: hidden; visibility: hidden; font-weight: 600;
}
/* The chosen mode at work (a translation on its way): a small spinner in the button's own left
   padding, so its width doesn't change. A pulse alone went unnoticed (a user test, 2026-11-27). */
[role="radio"] { position: relative; padding-left: 19px; padding-right: 19px; }
.busy [aria-checked="true"]::before {
  content: ""; position: absolute; left: 6px; top: 50%; width: 8px; height: 8px; margin-top: -4px;
  border-radius: 50%; box-sizing: border-box; border: 1.5px solid rgba(0, 0, 0, .2); border-top-color: #000;
  animation: spin .8s linear infinite;
}
.caption {
  max-width: 100%; text-align: center; text-wrap: balance;
  font: 500 13px/1.4 ${FONT}; color: rgba(255, 255, 255, .85); text-shadow: 0 1px 2px rgba(0, 0, 0, .4);
}
/* An action at work ("Searching…"): a spinner in its place, not clickable meanwhile. */
.working { display: inline-flex; align-items: center; gap: 8px; cursor: default; color: #fff; }
.working:hover { background-color: transparent; }
.working::before {
  content: ""; width: 12px; height: 12px; border-radius: 50%; box-sizing: border-box;
  border: 2px solid rgba(255, 255, 255, .3); border-top-color: #fff; animation: spin .8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
/* Empty, the caption takes no room but stays in place, so what it says next is read out. */
.caption:empty { margin-top: -8px; }
/* Reduced motion: busy shows still, the selected button dimmed and the spinner at rest. */
@media (prefers-reduced-motion: reduce) {
  .actions > button:hover, .actions > a:hover { transform: none; }
  .busy [aria-checked="true"]::before { animation: none; border-color: rgba(0, 0, 0, .45); }
  .working::before { animation: none; }
}
`;

const LABELS: [Mode, MessageKey, string][] = [['original', 'modeOriginal', 'O'], ['romanized', 'modeRomanized', 'R'], ['translated', 'modeTranslated', 'T']];

export interface NoticeAction {
  label: string;
  /** A link opened in a new tab, or a function run on click. */
  href?: string;
  run?: () => void;
  primary?: boolean;
  /** At work (e.g. "Searching…"): a spinner, and not clickable. */
  busy?: boolean;
}

export interface Notice {
  /** The song this notice is for: its buttons act on that song, so another song's notice is another one. */
  key: string;
  /** Short status under the actions (e.g. "Still no lyrics"); empty: none. */
  caption: string;
  actions: NoticeAction[];
}

/** The full lyrics view, not Spotify's small lyrics card in the sidebar. */
const isFullView = (a: Anchor) => a.width >= 420 && a.height >= 260;

/** What identifies a notice's buttons: its song, what they say and which is highlighted. They are rebuilt when it changes. */
export const noticeIdentity = (n: Notice) => `${n.key}\n${n.caption}\n${n.actions.map((a) => `${a.label}${a.primary ? '*' : ''}${a.busy ? '…' : ''}`).join('|')}`;

export class Pill {
  private host = document.createElement('sk-pill');
  private switcher: HTMLDivElement;
  private switcherCapsule: HTMLDivElement;
  private buttons = new Map<Mode, HTMLButtonElement>();
  private switcherCaption: HTMLDivElement;
  private noticeSlot: HTMLDivElement;
  private noticeCapsule: HTMLDivElement;
  private noticeCaption: HTMLDivElement;
  private noticeKey = '';
  private shadow: ShadowRoot;
  private onPick: (m: Mode) => void;

  constructor(onPick: (m: Mode) => void) {
    this.onPick = onPick;
    const shadow = (this.shadow = this.host.attachShadow({ mode: 'closed' }));
    const style = document.createElement('style');
    style.textContent = CSS;
    [this.switcher, this.switcherCapsule, this.switcherCaption] = slot(t('mainLine'));
    // One choice of three: a radio group. Tab reaches the selected option; the arrow keys,
    // Home and End move to another and select it.
    this.switcherCapsule.setAttribute('role', 'radiogroup');
    for (const [mode, message, key] of LABELS) {
      const label = t(message);
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.label = label;
      b.title = `${label} (${key})`;
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => onPick(mode));
      this.buttons.set(mode, b);
      this.switcherCapsule.append(b);
    }
    this.switcherCapsule.addEventListener('keydown', (e) => {
      if (this.moveKey(e, e.target)) e.stopPropagation();
    });
    [this.noticeSlot, this.noticeCapsule, this.noticeCaption] = slot(t('lyricsNotFound'), 'actions');
    shadow.append(style, this.switcher, this.noticeSlot);
  }

  /**
   * The arrow keys, Home and End on the switcher: move to another mode and select it. True when
   * the key was the switcher's. `on`: the focused element.
   */
  private moveKey(e: KeyboardEvent, on: EventTarget | null): boolean {
    const shown = [...this.buttons].filter(([, b]) => !b.hidden);
    const at = shown.findIndex(([, b]) => b === on);
    if (at < 0 || e.altKey || e.ctrlKey || e.metaKey) return false;
    const last = shown.length - 1;
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: last }[e.key];
    if (to === undefined) return false;
    e.preventDefault();
    const [mode, b] = shown[(to + shown.length) % shown.length];
    b.focus();
    this.onPick(mode);
    return true;
  }

  /**
   * For a listener on the window, capturing, added before Spotify's (main.ts): a key for the
   * focused switcher is handled here and goes no further. Spotify's own arrow keys seek the song
   * from a listener of its own that sees the key before the switcher could stop it (each arrow
   * moved the song 15 s as it changed the mode, found in a user test, 2026-11-27).
   */
  takeKey(e: KeyboardEvent): boolean {
    // Browsers show the window our host as the target (the shadow root is closed); some test
    // DOMs show the button itself.
    const ours = e.target === this.host || (e.target instanceof Node && this.shadow.contains(e.target));
    if (!ours || !this.moveKey(e, this.shadow.activeElement)) return false;
    e.stopImmediatePropagation();
    return true;
  }

  /** Where the switcher and the notice are (dev kit). */
  debugState() {
    const at = (el: HTMLElement) => (el.hidden ? null : { top: el.style.top, left: el.style.left });
    return { mounted: this.host.isConnected, at: this.switcher.dataset.at ?? null, switcher: at(this.switcher), notice: at(this.noticeSlot), noticeMaxWidth: this.noticeSlot.style.maxWidth, caption: this.switcherCaption.textContent ?? '', switcherButtons: !this.switcherCapsule.hidden };
  }

  /** Puts the controls in `container` (the lyrics view), or on body. */
  mount(container: Element | null = null) {
    const target = container ?? document.body;
    if (this.host.parentNode !== target) target.append(this.host);
  }

  remove() {
    this.host.remove();
  }

  /**
   * `mode` is the mode in effect for this song, `modes` the ones that change something for
   * it (a Latin-script song has nothing to romanize: Original and Translated only).
   * `captionAlone`: the caption shows even where the switcher doesn't (`visible` false).
   */
  update(o: { mode: Mode; modes: Mode[]; visible: boolean; anchor: Anchor | null; container?: Element | null; busy: boolean; caption?: string; captionAlone?: boolean }) {
    for (const [m, b] of this.buttons) {
      b.setAttribute('aria-checked', String(m === o.mode));
      b.tabIndex = m === o.mode ? 0 : -1;
      b.hidden = !o.modes.includes(m);
    }
    this.switcherCapsule.classList.toggle('busy', o.busy);
    this.switcherCaption.textContent = o.caption ?? '';
    // The caption says why something asked for isn't on screen: it shows without the switcher
    // too (hidden in the popup), in the switcher's spot.
    const alone = !o.visible && !!o.captionAlone && !!o.caption;
    this.switcherCapsule.hidden = alone;
    const show = (o.visible || alone) && !!o.anchor && isFullView(o.anchor);
    this.switcher.hidden = !show;
    if (show) this.placeSwitcher(o.anchor!, o.container ?? null, alone);
    else this.cutUnder(null);
  }

  /**
   * In Spotify's lyrics header, between its title and its buttons, when it fits there: clear of
   * the lines, which used to pass beneath it and lose words, and hidden and shown with Spotify's
   * own buttons when the player hides them while the mouse rests (the switcher stayed, then
   * moved under the pointer as they came back, and clicks landed on a lyric). Where it doesn't
   * fit (a narrow window), or with only a caption to show, under the header as before.
   */
  private placeSwitcher(a: Anchor, container: Element | null, alone: boolean) {
    const band = a.band;
    if (band && !alone) {
      const capsule = this.switcherCapsule.getBoundingClientRect();
      const margin = 16;
      if (capsule.width > 0 && band.right - band.left >= capsule.width + 2 * margin) {
        this.mount(band.header);
        const half = capsule.width / 2;
        const centerX = Math.min(Math.max(a.centerX, band.left + margin + half), band.right - margin - half);
        const top = band.top + (band.bottom - band.top - capsule.height) / 2;
        place(this.switcher, { ...a, top, centerX }, this.host);
        this.switcher.dataset.at = 'header';
        this.cutUnder(null);
        return;
      }
    }
    this.mount(container);
    place(this.switcher, a, this.host);
    this.switcher.dataset.at = 'below';
    this.cutUnder(container);
  }

  /** The view whose lines are cut under the switcher, its scroller and that scroller's listener. */
  private cut: { container: Element; scroller: HTMLElement | null; off: () => void } | null = null;

  /**
   * Where the switcher sits over the lines (under the header), the lines passing beneath it fade
   * out where they meet it (data-sk-cut), as Spotify's lines fade under its own header: whole
   * words are never hidden behind it. Checked as the lines scroll. null: none cut.
   */
  private cutUnder(container: Element | null) {
    if (this.cut && this.cut.container !== container) {
      this.cut.off();
      for (const el of this.cut.container.querySelectorAll<HTMLElement>('[data-sk-cut]')) uncut(el);
      this.cut = null;
    }
    if (!container) return;
    if (!this.cut) {
      const scroller = viewScroller(container);
      let frame = 0;
      const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; this.cutLines(); }); };
      scroller?.addEventListener('scroll', onScroll, { passive: true });
      this.cut = { container, scroller, off: () => { scroller?.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); } };
    }
    this.cutLines();
  }

  private cutLines() {
    if (!this.cut) return;
    const under = this.switcher.hidden ? 0 : this.switcher.getBoundingClientRect().bottom + 4;
    // Read every line's place first, then write: one layout, not one per line.
    const lines = [...this.cut.container.querySelectorAll<HTMLElement>(LINE_SELECTOR)];
    const cuts = lines.map((el) => {
      const r = el.getBoundingClientRect();
      return under && r.height > 0 && r.top < under && r.bottom > under - 200 ? Math.round(under - r.top) : 0;
    });
    lines.forEach((el, i) => {
      if (!cuts[i]) return uncut(el);
      if (!el.hasAttribute('data-sk-cut')) el.setAttribute('data-sk-cut', '');
      if (el.style.getPropertyValue('--sk-cut') !== `${cuts[i]}px`) el.style.setProperty('--sk-cut', `${cuts[i]}px`);
    });
  }

  /** Actions in the switcher's spot when the lyrics view is open but empty; null hides them. */
  notice(n: Notice | null, anchor: Anchor | null, container: Element | null = null) {
    if (!n || !anchor) {
      this.noticeSlot.hidden = true;
      return;
    }
    this.mount(container);
    const key = noticeIdentity(n);
    if (key !== this.noticeKey) {
      this.noticeKey = key;
      this.noticeCapsule.replaceChildren(
        ...n.actions.map((a) => {
          const el = a.href ? document.createElement('a') : document.createElement('button');
          // A link's own words say it opens a new tab (_locales addLyricsLrclib).
          el.textContent = a.label;
          if (!a.busy) el.dataset.label = a.label;
          if (a.primary) el.className = 'primary';
          if (a.busy) {
            el.className = 'working';
            el.setAttribute('aria-disabled', 'true');
          }
          if (el instanceof HTMLAnchorElement && a.href) {
            el.href = a.href;
            el.target = '_blank';
            el.rel = 'noopener noreferrer';
          }
          if (a.run && !a.busy) el.addEventListener('click', () => a.run!());
          return el;
        }),
      );
      this.noticeCapsule.hidden = n.actions.length === 0;
      this.noticeCaption.textContent = n.caption;
    }
    place(this.noticeSlot, anchor, this.host);
    this.noticeSlot.hidden = false;
  }
}

function uncut(el: HTMLElement) {
  if (!el.hasAttribute('data-sk-cut')) return;
  el.removeAttribute('data-sk-cut');
  el.style.removeProperty('--sk-cut');
}

/** `kind`: "capsule" (the switcher, one control of three options) or "actions" (separate buttons). */
function slot(label: string, kind: 'capsule' | 'actions' = 'capsule'): [HTMLDivElement, HTMLDivElement, HTMLDivElement] {
  const outer = document.createElement('div');
  outer.className = 'slot';
  outer.hidden = true;
  const capsule = document.createElement('div');
  capsule.className = kind;
  capsule.setAttribute('role', 'group');
  capsule.setAttribute('aria-label', label);
  // What the caption says is read out when it changes; the buttons beside it are not.
  const caption = document.createElement('div');
  caption.className = 'caption';
  caption.setAttribute('role', 'status');
  outer.append(capsule, caption);
  return [outer, capsule, caption];
}


/** Puts a slot at the anchor's viewport spot, measured from where the host sits. */
function place(el: HTMLElement, a: Anchor, host: Element) {
  const r = host.getBoundingClientRect();
  el.style.top = `${Math.round(a.top - r.top)}px`;
  el.style.left = `${Math.round(a.centerX - r.left)}px`;
  el.style.maxWidth = `${Math.max(200, Math.round(a.width - 48))}px`;
}
