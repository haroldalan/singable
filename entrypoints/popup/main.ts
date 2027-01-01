import { LANGUAGES, hasTranslit, intlCode, nativeName, rankByQuery } from '../../src/shared/languages';
import { call } from '../../src/shared/messages';
import { loadRecentLanguages, loadSettings, onSettingsChanged, rememberLanguage, resetSettings, saveSettings } from '../../src/shared/settings';
import { MODE_COMMANDS, needsRomanizing, shortcutsInBrief, yourLanguages } from './lists';
import { EXTRA_LANGS_MAX, type Mode, type Settings } from '../../src/shared/types';
import type { PageRequest, PageStatus } from '../../src/content/main';
import { AI_SERVER } from '../../src/shared/ai';
import { DEVKIT } from '../../src/devkit/protocol';
import { t, uiLanguage, type MessageKey } from '../../src/shared/i18n';
import { coloursKey, themeVars, type Palette } from '../../src/shared/palette';
import { MARK_PATH, markStroke } from '../../src/shared/mark';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

// The mark in the header is drawn from the one path (src/shared/mark.ts).
const markPath = document.querySelector('#mark path');
markPath?.setAttribute('d', MARK_PATH);
markPath?.setAttribute('stroke-width', String(markStroke(24)));

// ── The popup's words in the listener's language (src/shared/i18n.ts) ──
document.documentElement.lang = uiLanguage();
for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as MessageKey);
for (const [attr, data] of [['title', 'i18nTitle'], ['placeholder', 'i18nPlaceholder'], ['aria-label', 'i18nAriaLabel']] as const) {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-${attr === 'aria-label' ? 'i18n-aria-label' : `i18n-${attr}`}]`)) {
    el.setAttribute(attr, t(el.dataset[data] as MessageKey));
  }
}
for (const label of document.querySelectorAll<HTMLLabelElement>('.seg label')) {
  label.title = `${label.textContent?.trim()} (${label.querySelector('input')!.value[0]!.toUpperCase()})`;
}

// ── Main line ──
const modeInputs = [...document.querySelectorAll<HTMLInputElement>('input[name="mode"]')];
for (const r of modeInputs) r.addEventListener('change', () => void saveSettings({ mode: r.value as Mode }));

// ── Translate into: the listener's own languages first, then common ones, then all, searchable ──
const QUICK = ['en', 'es', 'zh-CN', 'hi', 'fr', 'de', 'ja', 'ko', 'pt', 'ru'];
const langButton = $<HTMLButtonElement>('#lang-button');
const langName = $('#lang-name');
const panel = $('#lang-panel');
const search = $<HTMLInputElement>('#lang-search');
const list = $<HTMLUListElement>('#lang-list');
let current = 'en';
let active = -1;
/** The list was opened by "Add language", not to change the main one. */
let adding = false;
const addButton = $<HTMLButtonElement>('#lang-add');
const inPicker = (n: Node) => panel.contains(n) || langButton.contains(n) || addButton.contains(n);
/** The languages chosen lately, most recent first (settings.ts). */
let recent: string[] = [];
void loadRecentLanguages().then((r) => { recent = r; });

const englishName = (code: string) => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
/** Language names in the popup's own language (Intl's names); English names in English. */
const names = (() => {
  const ui = uiLanguage();
  if (/^en\b/i.test(ui) || typeof Intl.DisplayNames !== 'function') return null;
  try { return new Intl.DisplayNames([ui], { type: 'language' }); } catch { return null; }
})();
/** A language's name, as it reads in a sentence ("inglés" in Spanish). */
const nameOf = (code: string) => {
  try {
    const n = names?.of(intlCode(code));
    if (n && n.toLowerCase() !== intlCode(code).toLowerCase()) return n;
  } catch { /* a code Intl doesn't know: its English name */ }
  return englishName(code);
};
/** A language's name as a label ("Inglés"). */
const labelOf = (code: string) => { const n = nameOf(code); return n.charAt(0).toLocaleUpperCase(uiLanguage()) + n.slice(1); };
/** Each language's name in itself ("தமிழ்"), worked out once, when the list first opens; null where it reads as the label. */
let natives: Map<string, string | null> | null = null;
const nativeOf = (code: string) => {
  natives ??= new Map(LANGUAGES.map(([c]) => {
    const n = nativeName(c);
    return [c, n && n.toLowerCase() !== labelOf(c).toLowerCase() ? n : null];
  }));
  return natives.get(code) ?? null;
};
/** Other names people look for a language by. */
const ALSO_CALLED: Record<string, string> = { 'zh-CN': 'mandarin', 'zh-TW': 'mandarin cantonese', fil: 'tagalog', ms: 'melayu' };

/** The browser's languages, as tags: the one the extension speaks, then the web content ones. */
const browserTags = () => [uiLanguage(), ...(navigator.languages?.length ? navigator.languages : [navigator.language])];

function fillLanguages() {
  const f = search.value.trim().toLowerCase();
  // Found by its name in the popup's language, in English or in itself, or by its code.
  const labelled = LANGUAGES.map(([code]) => [code, labelOf(code)] as [string, string]);
  const match = ([code, name]: [string, string]) =>
    !f || name.toLowerCase().includes(f) || englishName(code).toLowerCase().includes(f) || code.toLowerCase() === f ||
    !!nativeOf(code)?.toLowerCase().includes(f) || !!ALSO_CALLED[code]?.includes(f);
  const byCode = (codes: string[]) => codes.map((c) => labelled.find(([code]) => code === c)).filter((l): l is [string, string] => !!l);
  const mine = yourLanguages([current, ...recent], browserTags());
  const common = QUICK.filter((c) => !mine.includes(c));
  const yours = rankByQuery(byCode(mine).filter(match), f);
  const quick = rankByQuery(byCode(common).filter(match), f);
  const rest = rankByQuery(labelled.filter(([c]) => !mine.includes(c) && !common.includes(c)).filter(match), f);
  const nodes: HTMLLIElement[] = [];
  let i = 0;
  for (const [label, langs] of [[t('langYours'), yours], [t('langCommon'), quick], [t('langAll'), rest]] as const) {
    if (!langs.length) continue;
    const g = document.createElement('li');
    g.className = 'group';
    g.role = 'presentation';
    g.textContent = label;
    nodes.push(g);
    for (const [code, name] of langs) {
      const li = document.createElement('li');
      li.id = `lang-${i++}`;
      li.role = 'option';
      li.dataset.code = code;
      li.textContent = name;
      // Its own name beside it ("Tamil · தமிழ்"), isolated so a right-to-left name stays whole.
      const own = nativeOf(code);
      if (own) {
        const n = document.createElement('bdi');
        n.className = 'native';
        n.lang = intlCode(code);
        n.textContent = own;
        li.append(' · ', n);
      }
      li.setAttribute('aria-selected', String(code === current));
      nodes.push(li);
    }
  }
  if (!i) {
    const none = document.createElement('li');
    none.className = 'empty';
    none.textContent = t('langNone');
    nodes.push(none);
  }
  list.replaceChildren(...nodes);
  setActive(f ? 0 : options().findIndex((el) => el.dataset.code === current));
}

const options = () => [...list.querySelectorAll<HTMLElement>('li[role="option"]')];

function setActive(i: number) {
  const items = options();
  items[active]?.classList.remove('active');
  active = items.length ? Math.max(0, Math.min(i, items.length - 1)) : -1;
  const el = items[active];
  el?.classList.add('active');
  el?.scrollIntoView({ block: 'nearest' });
  if (el) search.setAttribute('aria-activedescendant', el.id);
  else search.removeAttribute('aria-activedescendant');
}

function openLanguages(open: boolean, refocus = true) {
  panel.hidden = !open;
  langButton.setAttribute('aria-expanded', String(open));
  search.setAttribute('aria-expanded', String(open));
  if (open) {
    search.value = '';
    fillLanguages();
    search.focus();
  } else if (refocus) (adding && !addButton.hidden ? addButton : langButton).focus();
}

function choose(code: string | undefined) {
  if (!code) return;
  if (adding) {
    if (settings && code !== current) void saveSettings({ extraLangs: [...settings.extraLangs, code] });
    void rememberLanguage(code).then((r) => { recent = r; }, () => {});
    openLanguages(false);
    return;
  }
  const left = current;
  current = code;
  langName.textContent = labelOf(code);
  void saveSettings({ targetLang: code });
  void rememberLanguage(code, left).then((r) => { recent = r; }, () => {});
  openLanguages(false);
}

langButton.addEventListener('click', () => { adding = false; openLanguages(panel.hidden); });
addButton.addEventListener('click', () => { adding = true; openLanguages(panel.hidden); });
search.addEventListener('input', fillLanguages);
search.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') setActive(active + 1);
  else if (e.key === 'ArrowUp') setActive(active - 1);
  else if (e.key === 'Enter') choose(options()[active]?.dataset.code);
  else if (e.key === 'Escape') openLanguages(false);
  else return;
  e.preventDefault();
});
// Focus leaving the language picker (Tab, a click elsewhere) closes it.
for (const el of [panel, langButton, addButton]) {
  el.addEventListener('focusout', (e) => {
    const to = (e as FocusEvent).relatedTarget as Node | null;
    if (!panel.hidden && !(to && inPicker(to))) openLanguages(false, false);
  });
}
list.addEventListener('click', (e) => choose((e.target as HTMLElement).closest<HTMLElement>('li[role="option"]')?.dataset.code));
// A click anywhere else closes the list (and leaves the focus where the click put it).
document.addEventListener('mousedown', (e) => {
  const t = e.target as Node;
  if (!panel.hidden && !inPicker(t)) openLanguages(false, false);
});

/** A row per further language (and the main one, when it can be transliterated). */
function renderExtras(s: Settings) {
  const rows = [s.targetLang, ...s.extraLangs].filter((c) => c !== s.targetLang || hasTranslit(c)).map((code) => {
    const row = document.createElement('div');
    row.className = 'lang-row';
    const name = document.createElement('span');
    name.textContent = labelOf(code);
    row.append(name);
    const add = (label: string, run: () => Partial<Settings>) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => { if (settings) void saveSettings(run()); });
      row.append(b);
      return b;
    };
    if (hasTranslit(code)) {
      const on = s.translitLangs.includes(code);
      add(t('translit'), () => ({ translitLangs: on ? s.translitLangs.filter((c) => c !== code) : [...s.translitLangs, code] }))
        .setAttribute('aria-pressed', String(on));
    }
    if (code !== s.targetLang) {
      const remove = add('×', () => ({ extraLangs: s.extraLangs.filter((c) => c !== code) }));
      remove.ariaLabel = remove.title = t('removeLanguage', nameOf(code));
    }
    return row;
  });
  $('#lang-extra').replaceChildren(...rows);
  addButton.hidden = s.extraLangs.length >= EXTRA_LANGS_MAX;
}

// ── Switches ──
const twoLines = $<HTMLInputElement>('#two-lines');
const twoRow = $('#two-row');
const twoDescription = $('#two-description');
twoLines.addEventListener('change', () => void saveSettings({ twoLines: twoLines.checked }));
const allLines = $<HTMLInputElement>('#all-lines');
const showPill = $<HTMLInputElement>('#show-pill');
const pillDescription = $('#pill-description');
allLines.addEventListener('change', () => void saveSettings({ allLines: allLines.checked }));
showPill.addEventListener('change', () => void saveSettings({ showPill: showPill.checked }));
const wordSweep = $<HTMLInputElement>('#word-sweep');
wordSweep.addEventListener('change', () => void saveSettings({ wordSweep: wordSweep.checked }));
// AI translations: only in builds that have a translation server.
const ai = $<HTMLInputElement>('#ai-translations');
const aiDescription = $('#ai-description');
$('#ai-row').hidden = !AI_SERVER;
ai.addEventListener('change', () => void saveSettings({ aiTranslations: ai.checked }));

let settings: Settings | null = null;
/** The translation server didn't answer when last asked (the background's health record). */
let aiPaused = false;
/**
 * Languages the translation server has said it doesn't translate into (it decides, not the
 * extension: src/background/text/ai.ts). Asked of the background for the language chosen.
 */
const aiUnserved = new Set<string>();
let aiAskedFor = '';
function askAiServes(target: string) {
  if (!AI_SERVER || target === aiAskedFor) return;
  aiAskedFor = target;
  void call('aiServes', { target }).then((serves) => {
    if (serves === !aiUnserved.has(target)) return;
    if (serves) aiUnserved.delete(target);
    else aiUnserved.add(target);
    if (settings) render(settings);
  }, () => {});
}

function render(s: Settings) {
  settings = s;
  for (const r of modeInputs) r.checked = r.value === s.mode;
  current = s.targetLang;
  langName.textContent = labelOf(current);
  allLines.checked = s.allLines;
  ai.checked = s.aiTranslations;
  askAiServes(s.targetLang);
  renderExtras(s);
  aiDescription.textContent = aiUnserved.has(s.targetLang)
    ? t('aiNotInto', nameOf(s.targetLang))
    // Not an error: Google's translations show meanwhile, and the server is asked again on its own.
    : s.aiTranslations && aiPaused ? t('aiPaused')
    : t('aiDesc');
  // All three lines include the original: this switch keeps its setting, greyed out, meanwhile.
  twoLines.checked = s.twoLines;
  twoLines.disabled = s.allLines;
  twoRow.classList.toggle('disabled', s.allLines);
  twoDescription.textContent = s.allLines ? t('twoIncluded') : t('twoDesc');
  // With all three lines on, every version is already on screen: the switcher is hidden and
  // its switch keeps its setting, greyed out, until the three lines go off again.
  showPill.checked = s.showPill;
  // With all three lines the switcher still picks which one is shown big: it stays up to the listener.
  pillDescription.textContent = t('pillDesc');
  wordSweep.checked = s.wordSweep;
  // The song row's wording depends on the mode and language (e.g. "Already in English").
  if (lastPage && !song.hidden) renderSong(lastPage, lastNote);
}

const settingsShown = loadSettings().then(render);
onSettingsChanged(render); // a shortcut or the in-page switcher changed something

// ── Status: one line; the song playing beneath it ──
/** The Spotify tab: this one if it is Spotify, else any open one. */
async function spotifyTab(): Promise<chrome.tabs.Tab | null> {
  const [here] = await chrome.tabs.query({ active: true, currentWindow: true });
  hereLoading = here?.status === 'loading';
  // A tab just opened has its address still on the way (pendingUrl).
  if ((here?.url || here?.pendingUrl)?.startsWith('https://open.spotify.com/')) return here!;
  const tabs = await chrome.tabs.query({ url: 'https://open.spotify.com/*' });
  return tabs.find((t) => t.audible) ?? tabs[0] ?? null;
}

// ── Colours: the song's in the Spotify tab (src/shared/palette.ts), neutral without one ──
const darkMode = matchMedia('(prefers-color-scheme: dark)');
let songPalette: Palette | null = null;
function paint(p: Palette | null) {
  songPalette = p;
  const root = document.documentElement.style;
  for (const name of ['--accent', '--on-accent', '--wash']) root.removeProperty(name);
  for (const [name, value] of Object.entries(themeVars(p, darkMode.matches))) root.setProperty(name, value);
}
darkMode.addEventListener('change', () => paint(songPalette));
// Part of the opening (reveal, below): the popup shows in the song's colours from the start.
const coloursShown = spotifyTab().then(async (t) => {
  if (t?.id === undefined) return;
  const key = coloursKey(t.id);
  const kept = (await chrome.storage.session.get(key))[key] as Palette | undefined;
  if (kept) paint(kept);
  // The song changes while the popup is open: its colours follow.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && key in changes) paint((changes[key].newValue as Palette | undefined) ?? null);
  });
}).catch(() => {});

/** The tab this popup is on is still loading (it may be the Spotify tab the toolbar button just opened). */
let hereLoading = false;
let tab: chrome.tabs.Tab | null = null;
const ask = <T>(req: PageRequest) =>
  tab?.id === undefined ? Promise.resolve(null) : (chrome.tabs.sendMessage(tab.id, req).catch(() => null) as Promise<T | null>);

const summary = $('#summary');
const song = $('#song');

function setSummary(state: 'ok' | 'bad' | 'idle', text: string) {
  summary.className = `summary ${state}`;
  summary.textContent = text;
}

type Action = { label: string; run: () => void; primary?: boolean; link?: boolean; title?: string };

function button(a: Action, group: HTMLElement): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = a.label;
  if (a.title) b.title = a.title;
  if (a.primary) b.className = 'primary';
  if (a.link) b.className = 'link';
  b.addEventListener('click', () => { for (const x of group.querySelectorAll('button')) x.disabled = true; a.run(); }, { once: true });
  return b;
}

const FROM: Record<string, MessageKey> = { found: 'lyricsFrom', upgraded: 'syncedFrom', restored: 'restoredFrom' };

let lastPage: PageStatus | null = null;
let lastNote = '';

/**
 * The song row: its title, with any part in another script romanized beside it ("봄날
 * (Bomnal) · BTS"; the green dot before it when all is well: see renderStatus), then one line
 * of text (with an inline link, e.g. Undo) and at most two buttons.
 */
function songRow(c: NonNullable<PageStatus['current']>, text: string, actions: Action[], inline?: Action) {
  const head = document.createElement('div');
  head.className = 'title';
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.role = 'img';
  dot.ariaLabel = t('workingDot');
  dot.title = t('workingDot');
  const name = document.createElement('span');
  name.className = 'name';
  const roman = romanTitle(c);
  const parts = [c.name, ...c.artists];
  parts.forEach((part, i) => {
    if (i) name.append(i === 1 ? ' · ' : ', ');
    name.append(part);
    const r = roman[i];
    if (r) {
      const span = document.createElement('span');
      span.className = 'roman';
      span.textContent = ` (${r})`;
      name.append(span);
    }
  });
  name.title = name.textContent ?? ''; // cut short when long: the whole of it on hover
  head.append(dot, name);
  const line = document.createElement('div');
  line.className = 'line';
  const label = document.createElement('span');
  label.textContent = text;
  const buttons = document.createElement('span');
  buttons.className = 'actions';
  if (inline) label.append(' ', button({ ...inline, link: true }, song));
  for (const a of actions) buttons.append(button(a, song));
  line.append(label, buttons);
  song.replaceChildren(head, ...(text || actions.length ? [line] : []));
  song.classList.toggle('stacked', actions.length > 1);
  song.hidden = false;
}

/**
 * The title and artists of a song, each romanized where it is in another script (Hangul,
 * kana...), by the background as lyrics are ('process'): null for a part in Latin letters, or
 * while its romanization is on its way, or when there is none.
 */
const romanTitles = new Map<string, (string | null)[]>();
function romanTitle(c: NonNullable<PageStatus['current']>): (string | null)[] {
  const parts = [c.name, ...c.artists];
  const known = romanTitles.get(c.id);
  if (known) return known;
  romanTitles.set(c.id, []);
  if (!parts.some(needsRomanizing)) return [];
  const one = async (text: string) => {
    if (!needsRomanizing(text)) return null;
    const r = (await call('process', { lines: [text], language: c.language, romanize: true, translateTo: null })).romanized?.[0]?.trim();
    return r && r !== text ? r.charAt(0).toLocaleUpperCase() + r.slice(1) : null;
  };
  void Promise.all(parts.map((p) => one(p).catch(() => null))).then((out) => {
    romanTitles.set(c.id, out);
    if (lastPage?.current?.id === c.id) renderSong(lastPage, lastNote);
  });
  return [];
}

/** What the extension does to a song it shows as it is, or '' when it changes it. */
function plainText(c: NonNullable<PageStatus['current']>): string {
  if (c.plain === 'romanized') return t('inLatinLetters', nameOf((c.language ?? current).split(/[-_]/)[0]!));
  if (c.plain === 'same') return t('alreadyIn', nameOf(current));
  if (c.plain === 'latin' && settings?.mode !== 'translated' && !settings?.allLines) return t('alreadyLatin');
  return '';
}

/** Who translated the lines on screen, when a translation is on screen. */
function translatorText(c: NonNullable<PageStatus['current']>): string {
  if (!(settings?.mode === 'translated' || settings?.allLines) || c.plain === 'same') return '';
  return c.translator === 'ai' ? t('translatedByAi')
    : c.translator === 'google' ? t('translatedByGoogle')
    : c.translator === 'both' ? t('translatedByBoth')
    : '';
}

/** Two sentences of the song row as one. */
const both = (...parts: string[]) => parts.filter(Boolean).join(' ');

function renderSong(page: PageStatus, note = '') {
  lastPage = page;
  lastNote = note;
  const c = page.current;
  if (!c) { song.hidden = true; return; }
  /** Sends the song back to Spotify, or undoes that. */
  const choose = (on: boolean) => () => void ask({ sk: 'not-this-song', on, id: c.id }).then(() => refresh());
  if (page.reload) {
    const reloadNow = { label: t('reloadNow'), primary: true, run: () => { void ask({ sk: 'reload', when: 'now' }); window.close(); } };
    // A choice made for this song can be undone until the reload.
    const undo = page.reload.reason === 'choice' ? { label: t('undo'), run: choose(!c.spotifyOnly) } : undefined;
    if (page.reload.scheduled) {
      songRow(c, t('reloadsWhenEnds'), [
        { label: t('dontReload'), run: () => void ask({ sk: 'reload', when: 'cancel' }).then(() => refresh()) },
        reloadNow,
      ], undo);
      return;
    }
    const what = page.reload.reason === 'found'
      ? t('foundAfterReload')
      : c.spotifyOnly ? t('spotifysAfterReload') : t('oursAgainAfterReload');
    songRow(c, t('whichStopsMusic', note || what), [
      { label: t('afterThisSong'), run: () => void ask({ sk: 'reload', when: 'after-song' }).then(() => refresh()) },
      reloadNow,
    ], undo);
    return;
  }
  if (c.spotifyOnly) {
    songRow(c, t('showingSpotifys'), [], { label: t('undo'), run: choose(false) });
    return;
  }
  if (c.noLyrics) {
    songRow(c, note || (c.instrumental ? t('instrumentalNone') : t('noLyricsFound')), [
      {
        label: t('searchAgain'),
        run: () => {
          songRow(c, t('searchingAgain'), []);
          void ask<{ found: boolean }>({ sk: 'search-again', id: c.id }).then((r) => refresh(r?.found ? '' : t('stillNoLyrics')));
        },
      },
    ]);
    return;
  }
  if (c.ours) {
    songRow(c, both(t(FROM[c.ours.kind] ?? 'lyricsFrom', c.ours.source), translatorText(c)), [],
      { label: t('wrongLyrics'), title: t('wrongLyricsTitle'), run: choose(true) });
    return;
  }
  // Nothing on screen yet: where to look (a first-time user doesn't know). Otherwise Spotify's
  // own lyrics, and what the extension does with them.
  const plain = plainText(c);
  songRow(c, page.linesOnScreen ? both(plain || t('spotifysLyrics'), translatorText(c)) : t('openLyricsHint'), []);
}

async function refresh(note = '') {
  const page = await ask<PageStatus>({ sk: 'page-status' });
  if (page?.pageSeenAt) renderSong(page, note);
}

async function renderStatus() {
  tab = await spotifyTab();
  const [page, health] = await Promise.all([ask<PageStatus>({ sk: 'page-status' }), call('health', {}).catch(() => null)]);
  const sources = { lrclib: 'LRCLIB', ytm: 'YouTube Music', unison: 'Unison', google: t('googleTranslateName') } as const;
  // The AI server not answering isn't a failure of the extension (Google's translations show):
  // said under its own switch, never in the status line.
  const paused = health?.sources.ai?.ok === false;
  if (paused !== aiPaused) {
    aiPaused = paused;
    if (settings) render(settings);
  }
  let failing = '';
  if (health?.googleBlockedUntil) {
    failing = t('pausedUntil', new Date(health.googleBlockedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  } else {
    const down = (Object.keys(sources) as (keyof typeof sources)[]).find((k) => health?.sources[k] && !health.sources[k]!.ok);
    if (down) failing = t('notAnswering', sources[down]);
  }
  // The toolbar button opens Spotify and this popup together: a tab seen loading is asked
  // again until its page answers, and a little longer once it has loaded.
  const silent = !!tab && !page?.pageSeenAt;
  // A tab just opened may not have its address yet (Firefox: "about:blank" until Spotify
  // answers), so no Spotify tab is found at all: this popup only ever opens on one.
  const opening = !tab && hereLoading;
  if (opening || (silent && tab!.status === 'loading')) sawLoading = true;
  else if (silent && sawLoading && !loadedAt) loadedAt = Date.now();
  const starting = opening || (silent && sawLoading && (tab!.status === 'loading' || Date.now() - loadedAt < STARTING_GRACE_MS));
  if (starting) setSummary('idle', t('openingSpotify'));
  else if (!tab) setSummary('idle', t('openSpotifyHint'));
  else if (!page?.pageSeenAt) setSummary('bad', t('reloadToStart'));
  else if (failing) setSummary('bad', failing);
  else setSummary('ok', t('working'));
  if (page?.pageSeenAt) renderSong(page);
  // With a song row and everything fine, the song's own line carries the green dot: one line less.
  const merged = !song.hidden && summary.classList.contains('ok');
  summary.hidden = merged;
  song.classList.toggle('with-dot', merged);
  if (starting) setTimeout(() => void renderStatus(), STARTING_POLL_MS);
}

/** How often a Spotify tab that is still loading is asked again. */
const STARTING_POLL_MS = 400;
/** How long a loaded tab's page gets to answer before it is taken for one that needs a reload. */
const STARTING_GRACE_MS = 3000;
/** This popup saw the tab loading; and when it first saw it loaded with its page still silent. */
let sawLoading = false;
let loadedAt = 0;

// ── Storage, Clear cache and Reset data ──
const kb = (b: number) => (b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
/**
 * The cache holds no lyrics, romanizations or translations: nothing in storage.local but the
 * cache's own bookkeeping (src/background/cache.ts: its index, listing every entry, and the
 * pauses Google asked for).
 */
async function cacheEmpty(bytes: number): Promise<boolean> {
  if (bytes === 0) return true;
  if (bytes >= 1024) return false;
  try {
    const index = (await chrome.storage.local.get('cache-index'))['cache-index'] as Record<string, number> | undefined;
    return !index || Object.keys(index).length === 0;
  } catch {
    return false;
  }
}
async function renderStorage() {
  let sync = 0;
  try {
    const area = chrome.storage.sync as chrome.storage.StorageArea & { getBytesInUse?: (keys: null) => Promise<number> };
    sync = typeof area.getBytesInUse === 'function'
      ? await area.getBytesInUse(null)
      : new TextEncoder().encode(JSON.stringify(await chrome.storage.sync.get(null))).length;
  } catch { /* shown as 0 */ }
  const local = await call('storage', {}).catch(() => null);
  const cache = !local ? t('unknown') : (await cacheEmpty(local.bytes)) ? t('cacheEmpty') : kb(local.bytes);
  $('#storage-info').textContent = t('storageInfo', kb(sync), cache);
}

const announce = (text: string) => { $('#announce').textContent = text; };

// Clear cache and Reset data ask first, the same way: a question with Cancel and the action.
interface Ask { from: HTMLButtonElement; question: MessageKey; action: MessageKey; run: () => Promise<void> }
const confirmBox = $('#confirm');
const confirmOk = $<HTMLButtonElement>('#confirm-ok');
let asking: Ask | null = null;
function showConfirm(a: Ask | null, refocus = true) {
  const was = asking;
  asking = a;
  confirmBox.hidden = !a;
  if (a) {
    $('#confirm-text').textContent = t(a.question);
    confirmOk.textContent = t(a.action);
    $<HTMLButtonElement>('#confirm-cancel').focus();
  } else if (refocus) was?.from.focus();
}
const clearCache: Ask = {
  from: $<HTMLButtonElement>('#clear'),
  question: 'clearConfirm',
  action: 'clear',
  run: async () => { await call('clearCache', {}).catch(() => null); },
};
const resetData: Ask = {
  from: $<HTMLButtonElement>('#reset'),
  question: 'resetConfirm',
  action: 'reset',
  run: async () => {
    await Promise.all([resetSettings(), call('clearCache', {}).catch(() => null)]);
    recent = [];
    render(await loadSettings());
  },
};
for (const a of [clearCache, resetData]) a.from.addEventListener('click', () => showConfirm(asking === a ? null : a));
$('#confirm-cancel').addEventListener('click', () => showConfirm(null));
confirmBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') showConfirm(null); });
confirmOk.addEventListener('click', async () => {
  const a = asking;
  if (!a) return;
  showConfirm(null);
  await a.run();
  if (a === clearCache) announce(t('cleared'));
  await renderStorage();
});

// Dev builds: the dev kit reads this popup's text and closes it (src/devkit/background.ts).
if (DEVKIT) {
  chrome.runtime.onMessage.addListener((msg: { skDevPopup?: string; texts?: string[] } | undefined, _sender, reply: (r: string) => void) => {
    if (msg?.skDevPopup === 'text') reply(document.body.innerText.replace(/\s*\n\s*/g, ' | '));
    else if (msg?.skDevPopup === 'size') {
      const d = document.documentElement;
      // Anything wider than the popup, or cut off at its foot.
      const over = [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > d.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible'); }).map((el) => el.id || el.className || el.tagName).slice(0, 5);
      // Descriptions that wrap onto a second line.
      const wrapped = [...document.querySelectorAll('.sub')].filter((el) => el.getClientRects().length && el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight || '0') * 1.5).map((el) => (el.textContent ?? '').trim().slice(0, 30));
      // Other texts tried in the Word by word description: how many lines each takes.
      const desc = document.getElementById('sweep-description');
      const was = desc?.textContent ?? '';
      const tried = (msg.texts ?? []).map((t) => {
        if (!desc) return null;
        desc.textContent = t;
        return Math.round(desc.getBoundingClientRect().height / parseFloat(getComputedStyle(desc).lineHeight || '1'));
      });
      if (desc) desc.textContent = was;
      // The footer's rows, as drawn and with the longest "Made with" and "Privacy" tried in it.
      const foot = document.querySelector('footer');
      const made = document.querySelector('footer .made > span');
      const priv = document.querySelector('footer .privacy');
      const rows = () => (foot ? Math.round(foot.getBoundingClientRect().height) : 0);
      const footer = [rows()];
      if (made && priv && msg.texts?.length === 2) {
        const [m, p] = [made.textContent, priv.textContent];
        made.textContent = msg.texts[0];
        priv.textContent = msg.texts[1];
        footer.push(rows());
        made.textContent = m;
        priv.textContent = p;
      }
      reply(JSON.stringify({ width: d.clientWidth, height: d.scrollHeight, viewport: innerHeight, over, wrapped, tried, footer }));
    }
    else if (msg?.skDevPopup === 'close') { reply('closing'); setTimeout(() => window.close(), 0); }
    return false;
  });
}

$('#version').textContent = `v${chrome.runtime.getManifest().version}`;
// ── Shortcuts: the keys assigned to the three modes, or a way to assign them ──
const shortcutsLink = $<HTMLAnchorElement>('#shortcuts');
shortcutsLink.addEventListener('click', (e) => {
  e.preventDefault();
  // Firefox opens its shortcut settings directly (a page tab may not be opened for about:addons);
  // Chrome and Edge have a page for them.
  const commands = chrome.commands as typeof chrome.commands & { openShortcutSettings?: () => Promise<void> };
  if (navigator.userAgent.includes('Firefox')) void commands.openShortcutSettings?.();
  else void chrome.tabs.create({ url: navigator.userAgent.includes('Edg/') ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts' });
});
/** "Alt+Shift+O/R/T anywhere" when the browser has keys for the modes, "Set shortcuts" when it has none. */
async function renderShortcuts() {
  let brief = '';
  try {
    // Firefox answers on browser.commands; Chrome and Edge on chrome.commands.
    const api = (globalThis as { browser?: { commands?: typeof chrome.commands } }).browser?.commands ?? chrome.commands;
    const all = await api.getAll();
    brief = shortcutsInBrief(MODE_COMMANDS.map((name) => all.find((c) => c.name === name)?.shortcut));
  } catch { /* no commands here: offered to set */ }
  shortcutsLink.textContent = brief ? t('keysAnywhere', brief) : t('setShortcuts');
}

// Shown whole: once the settings, the status, the storage line and the song's colours are in (at most 300 ms;
// past that, whatever is still on its way arrives on screen).
const REVEAL_MS = 300;
void Promise.race([
  Promise.allSettled([settingsShown, renderStatus(), renderStorage(), coloursShown, renderShortcuts()]),
  new Promise((r) => setTimeout(r, REVEAL_MS)),
]).then(() => {
  // Styles worked out with the real values, still without transitions, before turning them on:
  // otherwise the switches would slide from their defaults.
  void document.body.offsetHeight;
  document.documentElement.classList.remove('loading');
});
