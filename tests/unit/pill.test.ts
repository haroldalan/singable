// @vitest-environment happy-dom
// The switcher lives inside Spotify's lyrics view, not on body: Spotify opens the view with a
// view transition that draws the view as one layer above the page, so a switcher on body
// only showed once the animation had ended (it popped in, 2026-11-10).
import { describe, expect, it } from 'vitest';
import { Pill, noticeIdentity, type Notice } from '../../src/content/pill';

const anchor = { top: 148, centerX: 700, width: 1384, height: 538 };
const state = { mode: 'romanized' as const, modes: ['original', 'romanized', 'translated'] as ('original' | 'romanized' | 'translated')[], busy: false };

describe('the switcher', () => {
  it('goes inside the lyrics view, at the spot under its header', () => {
    document.body.innerHTML = '<div id="view"><div id="lines"></div></div>';
    const view = document.getElementById('view')!;
    const pill = new Pill(() => {});
    pill.update({ ...state, visible: true, anchor, container: view });
    expect(document.querySelector('sk-pill')?.parentElement).toBe(view);
    expect(pill.debugState().switcher).toEqual({ top: '148px', left: '700px' });
  });

  it('follows the view into the new element Spotify mounts when it is opened again', () => {
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    const pill = new Pill(() => {});
    pill.update({ ...state, visible: true, anchor, container: document.getElementById('a') });
    pill.update({ ...state, visible: true, anchor, container: document.getElementById('b') });
    expect(document.querySelectorAll('sk-pill')).toHaveLength(1);
    expect(document.querySelector('sk-pill')?.parentElement?.id).toBe('b');
  });

  it('falls back to body when the view has no element of its own', () => {
    document.body.innerHTML = '';
    const pill = new Pill(() => {});
    pill.update({ ...state, visible: true, anchor, container: null });
    expect(document.querySelector('sk-pill')?.parentElement).toBe(document.body);
  });

  it('stays hidden (and out of the page) until there is a view to show it in', () => {
    document.body.innerHTML = '';
    const pill = new Pill(() => {});
    pill.update({ ...state, visible: false, anchor: null, container: null });
    expect(pill.debugState()).toMatchObject({ mounted: false, switcher: null });
  });
});

/** A switcher and its shadow root (closed: caught as it is attached). */
function made(onPick: (m: string) => void = () => {}) {
  let root!: ShadowRoot;
  const attach = HTMLElement.prototype.attachShadow;
  HTMLElement.prototype.attachShadow = function (o) { root = attach.call(this, o); return root; };
  const pill = new Pill(onPick);
  HTMLElement.prototype.attachShadow = attach;
  return { pill, root };
}

describe('the switcher as a radio group', () => {
  function setup(modes: ('original' | 'romanized' | 'translated')[] = state.modes) {
    document.body.innerHTML = '<div id="view"></div>';
    const picked: string[] = [];
    const { pill, root } = made((m) => picked.push(m));
    pill.update({ ...state, modes, visible: true, anchor, container: document.getElementById('view') });
    const group = root.querySelector('[role="radiogroup"]')!;
    const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true }));
    return { root, pill, group, radios, picked, key };
  }

  it('is one choice: the selected option is checked and the only one Tab reaches', () => {
    const { radios } = setup();
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
    expect(radios.some((r) => r.hasAttribute('aria-pressed'))).toBe(false);
  });

  it('moves and selects with the arrow keys, Home and End, round the shown options only', () => {
    const { radios, picked, key, root } = setup();
    key(radios[1], 'ArrowRight');
    key(radios[2], 'ArrowRight');
    key(radios[0], 'ArrowLeft');
    key(radios[1], 'Home');
    key(radios[1], 'End');
    expect(picked).toEqual(['translated', 'original', 'translated', 'original', 'translated']);
    expect(root.activeElement).toBe(radios[2]);
    // A Latin-script song: no Romanized to land on.
    const latin = setup(['original', 'translated']);
    latin.key(latin.radios[0], 'ArrowDown');
    expect(latin.picked).toEqual(['translated']);
  });

  it('leaves other keys, and clicks, as they were', () => {
    const { radios, picked, key } = setup();
    expect(key(radios[1], 'r')).toBe(true); // not cancelled: the page's O / R / T still hear it
    radios[0].click();
    expect(picked).toEqual(['original']);
  });

  it('keeps room for each label in bold, so nothing moves when another is selected', () => {
    const { radios } = setup();
    expect(radios.map((r) => r.dataset.label)).toEqual(radios.map((r) => r.textContent));
  });

  it('says the caption out loud, not its buttons', () => {
    const { root, pill } = setup();
    pill.update({ ...state, visible: true, anchor, container: document.getElementById('view'), caption: 'Translation isn’t available right now' });
    const live = [...root.querySelectorAll('[role="status"]')];
    expect(live.length).toBe(2); // the switcher's caption and the notice's
    expect(live.every((el) => el.className === 'caption' && !el.querySelector('button, a'))).toBe(true);
  });
});

describe('the lines under the switcher', () => {
  function setup() {
    document.body.innerHTML = '<div id="view"><div id="header"></div><div id="sc" style="overflow-y: scroll; height: 600px"><div style="height: 1300px"></div></div></div>';
    const sc = document.getElementById('sc')!;
    Object.defineProperty(sc, 'clientHeight', { value: 600 });
    sc.getBoundingClientRect = () => ({ top: 100, bottom: 700, left: 0, right: 1384, width: 1384, height: 600, x: 0, y: 100, toJSON() {} });
    return { sc, view: document.getElementById('view')! };
  }

  it('are kept clear of it: the scroller is masked down to just under it, and no more once it hides', () => {
    const { sc, view } = setup();
    const { pill, root } = made();
    // The switcher (and its caption) end 207 px down the page; the scroller starts at 100.
    const slot = root.querySelector<HTMLElement>('.slot')!;
    slot.getBoundingClientRect = () => ({ top: 148, bottom: 207, left: 0, right: 0, width: 0, height: 59, x: 0, y: 148, toJSON() {} });
    pill.update({ ...state, visible: true, anchor, container: view });
    expect(sc.hasAttribute('data-sk-clear')).toBe(true);
    expect(sc.style.getPropertyValue('--sk-clear')).toBe('111px');
    pill.update({ ...state, visible: false, anchor, container: view });
    expect(sc.hasAttribute('data-sk-clear')).toBe(false);
    expect(sc.style.getPropertyValue('--sk-clear')).toBe('');
  });

  it('are left alone in a scroller that paints its own background (the mask would cut it away)', () => {
    const { sc, view } = setup();
    sc.style.backgroundColor = 'rgb(40, 40, 40)';
    new Pill(() => {}).update({ ...state, visible: true, anchor, container: view });
    expect(sc.hasAttribute('data-sk-clear')).toBe(false);
  });
});

describe('the no-lyrics notice', () => {
  const search = { label: 'Search again', run: () => {} };
  const add = { label: 'Add lyrics to LRCLIB', href: 'https://lrclib.net/' };

  it('is redrawn when only the highlight moves (the buttons keep their places)', () => {
    const before: Notice = { key: 's', caption: '', actions: [search, { ...add, primary: true }] };
    const after: Notice = { key: 's', caption: '', actions: [{ ...search, primary: true }, add] };
    expect(noticeIdentity(before)).not.toBe(noticeIdentity(after));
  });

  it('takes the view\'s width, not its zero-size host\'s: no text wrapped a word to a line', () => {
    document.body.innerHTML = '<div id="view"></div>';
    const pill = new Pill(() => {});
    pill.notice({ key: 's', caption: 'Lyrics found. Spotify shows them after a reload, which stops the music.', actions: [] }, anchor, document.getElementById('view'));
    expect(pill.debugState().notice).toMatchObject({ top: '148px', left: '700px' });
    expect(pill.debugState().noticeMaxWidth).toBe('1336px');
  });
});

describe('Spotify\'s empty lyrics view under the notice', () => {
  it('finds the element that scrolls the view, and the hold is undone by clear()', async () => {
    const { viewScroller, clear } = await import('../../src/content/decorate');
    document.body.innerHTML = '<div id="view"><div id="sc" style="overflow-y: scroll; height: 600px"><div style="height: 1300px"></div></div></div>';
    const sc = document.getElementById('sc')!;
    Object.defineProperty(sc, 'clientHeight', { value: 600 });
    expect(viewScroller(document.getElementById('view'))).toBe(sc);
    sc.setAttribute('data-sk-still', '');
    clear();
    expect(sc.hasAttribute('data-sk-still')).toBe(false);
  });
});
