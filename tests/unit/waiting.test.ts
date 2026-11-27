// @vitest-environment happy-dom
// While a song is being romanized or translated, the lines that will change say so (a band of
// light across the main line, STYLE's data-sk-wait), and when a translation can't be had the
// page says that instead. One status, three states: on its way, can't be had, nothing to say.
import { describe, expect, it, vi } from 'vitest';
import { HOLD_MS, LineStore, type AiLookup, type AiProcessor, type Processor } from '../../src/content/lineStore';
import { View, willChange } from '../../src/content/view';
import { STYLE } from '../../src/content/decorate';
import { Pill } from '../../src/content/pill';
import { DEFAULT_SETTINGS, type Processed, type Settings } from '../../src/shared/types';

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const settings = (p: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, aiTranslations: false, ...p });

/** A processor answered by hand: `answer` (or `fail`) settles the request made last. */
function held() {
  let settle: { resolve: (p: Processed) => void; reject: (e: Error) => void } | null = null;
  const process: Processor = () => new Promise((resolve, reject) => { settle = { resolve, reject }; });
  return {
    process,
    answer: (p: Processed) => settle!.resolve(p),
    fail: (message: string) => settle!.reject(new Error(message)),
  };
}

function lyricsDom(lines: string[]) {
  document.body.innerHTML = `<div class="list">${lines.map((l) => `<div data-testid="lyrics-line"><div>${l}</div></div>`).join('')}</div>`;
  return [...document.querySelectorAll('[data-testid="lyrics-line"]')] as HTMLElement[];
}
const waiting = (els: HTMLElement[]) => els.map((el) => el.hasAttribute('data-sk-wait'));

describe('a song\'s status', () => {
  it('is "translating" until a translation is on screen, then nothing', async () => {
    const g = held();
    const store = new LineStore(g.process, settings({ mode: 'translated' }));
    const song = store.addSong(['사랑해'], 'ko');
    expect(store.status(song)).toMatchObject({ pending: true, translating: true, romanizing: true });
    g.answer({ script: 'Kore', romanized: ['saranghae'], translated: ['I love you'] });
    await flush();
    expect(store.status(song)).toEqual({ pending: false, romanizing: false, translating: false });
  });

  it('says a translation can\'t be had only when none is on its way', async () => {
    const g = held();
    const store = new LineStore(g.process, settings({ mode: 'translated' }));
    const song = store.addSong(['사랑해'], 'ko');
    expect(store.status(song).translateError).toBeUndefined();
    g.fail('rate-limited');
    await flush();
    expect(store.status(song)).toMatchObject({ pending: false, translateError: 'rate-limited' });
    store.stop();
  });

  it('keeps waiting on the AI\'s translation when Google\'s failed, and says nothing is wrong once it shows', async () => {
    const g = held();
    let fromAi!: (t: (string | null)[]) => void;
    const ai: AiProcessor = () => new Promise((r) => { fromAi = (translated) => r({ translated, gaps: 0 }); });
    const store = new LineStore(g.process, settings({ mode: 'translated', aiTranslations: true }), ai);
    const song = store.addSong(['사랑해'], 'ko');
    store.touch(song, true); // on screen: the AI is asked
    g.fail('rate-limited');
    await flush();
    // Google gave up, the AI hasn't answered: still on its way, and no "not available".
    expect(store.status(song)).toMatchObject({ translating: true });
    expect(store.status(song).translateError).toBeUndefined();
    fromAi(['I love you']);
    await flush();
    // The AI's translation is on screen: Google's failure is nobody's business.
    expect(store.status(song)).toEqual({ pending: false, romanizing: false, translating: false });
    store.stop();
  });

  it('is not "translating" while the AI\'s version is on its way to replace Google\'s', async () => {
    const g = held();
    const ai: AiProcessor = () => new Promise(() => {});
    const store = new LineStore(g.process, settings({ mode: 'translated', aiTranslations: true }), ai);
    const song = store.addSong(['사랑해'], 'ko');
    store.touch(song, true);
    g.answer({ script: 'Kore', romanized: ['saranghae'], translated: ['I love you'] });
    await flush();
    expect(store.status(song).pending).toBe(false);
  });

  it('waits from the first moment: the question to the server comes before Google is asked', () => {
    const store = new LineStore(held().process, settings({ mode: 'translated', aiTranslations: true }), null, () => new Promise(() => {}));
    const song = store.addSong(['사랑해'], 'ko');
    expect(store.status(song).translating).toBe(true);
    store.stop();
  });
});

describe('the lines that say they are waiting', () => {
  it('are the ones a translation will change: every line with words, never a "♪"', async () => {
    const g = held();
    const s = settings({ mode: 'translated' });
    const store = new LineStore(g.process, s);
    store.addSong(['사랑해', '♪', 'Oh yeah'], 'ko');
    const els = lyricsDom(['사랑해', '♪', 'Oh yeah']);
    const view = new View(store, s);
    view.pass();
    expect(waiting(els)).toEqual([true, false, true]);
    g.answer({ script: 'Kore', romanized: ['saranghae', null, null], translated: ['I love you', null, null] });
    await flush();
    view.pass();
    expect(waiting(els)).toEqual([false, false, false]);
    view.stop();
  });

  it('are the ones a romanization will change: a line already in Latin letters stays still', () => {
    const s = settings({ mode: 'romanized' });
    const store = new LineStore(held().process, s);
    store.addSong(['사랑해', 'Oh yeah', '♪'], 'ko');
    const els = lyricsDom(['사랑해', 'Oh yeah', '♪']);
    const view = new View(store, s);
    view.pass();
    expect(waiting(els)).toEqual([true, false, false]);
    view.stop();
  });

  it('stop saying so when the translation fails (the caption takes over)', async () => {
    const g = held();
    const s = settings({ mode: 'translated' });
    const store = new LineStore(g.process, s);
    store.addSong(['사랑해'], 'ko');
    const els = lyricsDom(['사랑해']);
    const view = new View(store, s);
    view.pass();
    expect(waiting(els)).toEqual([true]);
    g.fail('rate-limited');
    await flush();
    view.pass();
    expect(waiting(els)).toEqual([false]);
    view.stop();
    store.stop();
  });

  it('are left clean when the view stops', () => {
    const s = settings({ mode: 'translated' });
    const store = new LineStore(held().process, s);
    store.addSong(['사랑해'], 'ko');
    const els = lyricsDom(['사랑해']);
    const view = new View(store, s);
    view.pass();
    view.stop();
    expect(waiting(els)).toEqual([false]);
  });

  it('willChange: by what the song waits for', () => {
    const none = { romanizing: false, translating: false };
    expect(willChange('사랑해', none)).toBe(false);
    expect(willChange('Te quiero', { ...none, translating: true })).toBe(true);
    expect(willChange('Te quiero', { ...none, romanizing: true })).toBe(false);
    expect(willChange('Oh 사랑해', { ...none, romanizing: true })).toBe(true);
    expect(willChange('123 ♪', { romanizing: true, translating: true })).toBe(false);
  });
});

describe('the stylesheet for a waiting line', () => {
  /** The animation on a line's slots, with the stylesheet applied. */
  function animations(attrs: Record<string, string>) {
    document.head.innerHTML = `<style>${STYLE}</style>`;
    document.body.innerHTML = '<div data-testid="lyrics-line"><div>사랑해</div></div>';
    const line = document.querySelector('[data-testid="lyrics-line"]')!;
    for (const [k, v] of Object.entries(attrs)) line.setAttribute(k, v);
    // The shorthand as written (happy-dom doesn't split it into animation-name).
    const name = (el: Element) => getComputedStyle(el).animation.split(' ')[0] ?? '';
    return { own: name(line.firstElementChild!), line: name(line) };
  }
  const still = (name: string) => !name || name === 'none';

  it('moves the main line only, and nothing on a line that isn\'t waiting', () => {
    expect(still(animations({}).own)).toBe(true);
    // Not decorated: Spotify's own text is the main line.
    expect(animations({ 'data-sk-wait': '' }).own).toBe('sk-wait');
    expect(animations({ 'data-sk-wait': '', 'data-sk-big': 'c' }).own).toBe('sk-wait');
    // Our romanization is the main line: Spotify's text beneath it stays still.
    expect(still(animations({ 'data-sk-wait': '', 'data-sk-big': 'a', 'data-sk-a': 'saranghae' }).own)).toBe(true);
    // Never the line's own box: its height and place are Spotify's.
    expect(still(animations({ 'data-sk-wait': '', 'data-sk-big': 'a', 'data-sk-a': 'saranghae' }).line)).toBe(true);
  });

  it('starts after a moment (a song ready at once never flickers) and respects reduced motion', () => {
    expect(STYLE).toMatch(/animation: sk-wait 1\.4s ease-in-out 0\.3s infinite/);
    expect(STYLE).toMatch(/prefers-reduced-motion: reduce[^}]*\{[^}]*\{ animation: sk-wait-still/s);
  });

  it('dims the rest of the line gradually, and sweeps every line together', () => {
    // Fully opaque until it starts, then down to half over a moment: no line drops at once.
    expect(STYLE).toMatch(/@property --sk-dim \{[^}]*initial-value: 1;/);
    expect(STYLE).toMatch(/sk-wait-in 0\.6s ease-out 0\.3s both/);
    expect(STYLE).toMatch(/@keyframes sk-wait-in \{\s*from \{ --sk-dim: 1; \}\s*to \{ --sk-dim: 0\.5; \}/);
    // The band is sized in px, not by each line's width, and moves one band width a sweep.
    expect(STYLE).toMatch(/mask-size: 1600px 100%/);
    const [, from, to] = STYLE.match(/@keyframes sk-wait \{\s*from \{ mask-position: (-?\d+)px 0; \}\s*to \{ mask-position: (-?\d+)px 0; \}/)!;
    expect(Number(to) - Number(from)).toBe(1600);
  });
});

describe('the caption that says a translation can\'t be had', () => {
  const anchor = { top: 148, centerX: 700, width: 1384, height: 538 };
  const state = { mode: 'translated' as const, modes: ['original', 'romanized', 'translated'] as ('original' | 'romanized' | 'translated')[], busy: false, anchor, container: null };

  it('shows without the switcher too (hidden in the popup)', () => {
    document.body.innerHTML = '';
    const pill = new Pill(() => {});
    pill.update({ ...state, visible: false, captionAlone: true, caption: 'Translation isn’t available right now' });
    expect(pill.debugState()).toMatchObject({ mounted: true, switcher: { top: '148px', left: '700px' } });
    // Nothing to say: nothing on the page.
    pill.update({ ...state, visible: false, captionAlone: true, caption: undefined });
    expect(pill.debugState().switcher).toBeNull();
  });

  it('never shows away from the lyrics', () => {
    document.body.innerHTML = '';
    const pill = new Pill(() => {});
    pill.update({ ...state, visible: false, captionAlone: false, caption: 'Translation isn’t available right now' });
    expect(pill.debugState().switcher).toBeNull();
  });
});

describe('romanized lines whose original script is still being looked for', () => {
  const romanized = ['kannaana kanne', 'en meethu saaya vaa'];
  const native = ['கண்ணான கண்ணே', 'என்மீது சாய வா'];
  function setup() {
    const asked: string[][] = [];
    const process: Processor = async (req) => { asked.push(req.lines); return { script: 'Taml', romanized: null, translated: req.lines.map((l) => `EN(${l})`) }; };
    const ai: AiProcessor = async (req) => { asked.push(req.lines); return { translated: null }; };
    const lookup: AiLookup = async (req) => { asked.push(req.lines); return { translated: null }; };
    const store = new LineStore(process, settings({ mode: 'translated', aiTranslations: true }), ai, lookup);
    let settle!: (replaced: boolean) => void;
    const original = new Promise<boolean>((r) => { settle = r; });
    return { store, asked, original, settle };
  }

  it('are not sent anywhere meanwhile, and say a translation is on its way', async () => {
    const { store, asked, original } = setup();
    const song = store.addSong(romanized, 'ta', original);
    store.touch(song, true); // on screen
    await flush();
    expect(asked).toEqual([]);
    expect(store.status(song)).toMatchObject({ pending: true, translating: true });
    // A settings change doesn't send them either.
    store.setSettings(settings({ mode: 'translated', targetLang: 'fr', aiTranslations: true }));
    await flush();
    expect(asked).toEqual([]);
  });

  it('are never translated once the original script has taken their place: it is, instead', async () => {
    const { store, asked, original, settle } = setup();
    const song = store.addSong(romanized, 'ta', original);
    const restored = store.addRestored(romanized, native, 'ta');
    settle(true);
    await flush();
    await new Promise((r) => setTimeout(r, 0));
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((lines) => lines[0] === native[0])).toBe(true);
    expect(store.status(song)).toEqual({ pending: false, romanizing: false, translating: false });
    // The lines on screen (still Spotify's romanized ones) are the restored song's.
    expect(store.songFor(romanized)).toBe(restored);
    store.touch(song, true);
    await flush();
    expect(asked.every((lines) => lines[0] === native[0])).toBe(true);
  });

  it('are translated as they are when no original script is found, or the search never answers', async () => {
    const none = setup();
    none.store.addSong(romanized, 'ta', none.original);
    none.settle(false);
    await flush();
    await new Promise((r) => setTimeout(r, 0));
    expect(none.asked.some((lines) => lines[0] === romanized[0])).toBe(true);

    vi.useFakeTimers();
    try {
      const never = setup();
      const song = never.store.addSong(romanized, 'ta', never.original);
      await vi.advanceTimersByTimeAsync(HOLD_MS - 1);
      expect(never.asked).toEqual([]);
      await vi.advanceTimersByTimeAsync(2);
      expect(never.asked.some((lines) => lines[0] === romanized[0])).toBe(true);
      // An answer that comes after all changes nothing.
      never.settle(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(song.replaced).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('are translated at once when the song is already known (nothing to wait for)', async () => {
    const { store, asked, original } = setup();
    store.addSong(romanized, 'ta');
    await flush();
    const before = asked.length;
    expect(before).toBeGreaterThan(0);
    const again = store.addSong(romanized, 'ta', original);
    expect(again.held).toBeFalsy();
  });
});
