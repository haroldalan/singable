import { LANGUAGES, rankByQuery } from '../../src/shared/languages';
import { call } from '../../src/shared/messages';
import { loadSettings, onSettingsChanged, resetSettings, saveSettings } from '../../src/shared/settings';
import type { Mode, Settings } from '../../src/shared/types';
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

// ── Translate into: common languages first, then all, searchable ──
const QUICK = ['en', 'es', 'zh-CN', 'hi', 'fr', 'de', 'ja', 'ko', 'pt', 'ru'];
const langButton = $<HTMLButtonElement>('#lang-button');
const langName = $('#lang-name');
const panel = $('#lang-panel');
const search = $<HTMLInputElement>('#lang-search');
const list = $<HTMLUListElement>('#lang-list');
let current = 'en';
let active = -1;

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
    const n = names?.of(code);
    if (n && n.toLowerCase() !== code.toLowerCase()) return n;
  } catch { /* a code Intl doesn't know: its English name */ }
  return englishName(code);
};
/** A language's name as a label ("Inglés"). */
const labelOf = (code: string) => { const n = nameOf(code); return n.charAt(0).toLocaleUpperCase(uiLanguage()) + n.slice(1); };

function fillLanguages() {
  const f = search.value.trim().toLowerCase();
  // Found by its name in the popup's language or in English, or by its code.
  const labelled = LANGUAGES.map(([code]) => [code, labelOf(code)] as [string, string]);
  const match = ([code, name]: [string, string]) =>
    !f || name.toLowerCase().includes(f) || englishName(code).toLowerCase().includes(f) || code.toLowerCase() === f;
  const common = rankByQuery(QUICK.map((c) => labelled.find(([code]) => code === c)).filter((l): l is [string, string] => !!l).filter(match), f);
  const rest = rankByQuery(labelled.filter(([c]) => !QUICK.includes(c)).filter(match), f);
  const nodes: HTMLLIElement[] = [];
  let i = 0;
  for (const [label, langs] of [[t('langCommon'), common], [t('langAll'), rest]] as const) {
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
  } else if (refocus) langButton.focus();
}

function choose(code: string | undefined) {
  if (!code) return;
  current = code;
  langName.textContent = labelOf(code);
  void saveSettings({ targetLang: code });
  openLanguages(false);
}

langButton.addEventListener('click', () => openLanguages(panel.hidden));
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
for (const el of [panel, langButton]) {
  el.addEventListener('focusout', (e) => {
    const to = (e as FocusEvent).relatedTarget as Node | null;
    if (!panel.hidden && !(to && (panel.contains(to) || langButton.contains(to)))) openLanguages(false, false);
  });
}
list.addEventListener('click', (e) => choose((e.target as HTMLElement).closest<HTMLElement>('li[role="option"]')?.dataset.code));
// A click anywhere else closes the list (and leaves the focus where the click put it).
document.addEventListener('mousedown', (e) => {
  const t = e.target as Node;
  if (!panel.hidden && !panel.contains(t) && !langButton.contains(t)) openLanguages(false, false);
});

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

type Action = { label: string; run: () => void; primary?: boolean; link?: boolean };

function button(a: Action, group: HTMLElement): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = a.label;
  if (a.primary) b.className = 'primary';
  if (a.link) b.className = 'link';
  b.addEventListener('click', () => { for (const x of group.querySelectorAll('button')) x.disabled = true; a.run(); }, { once: true });
  return b;
}

/**
 * The song row: its title, then one line of text (with an inline link, e.g. Undo) and at
 * most two buttons.
 */
function songRow(title: string, text: string, actions: Action[], inline?: Action) {
  const t = document.createElement('div');
  t.className = 'title';
  t.textContent = title;
  t.title = title; // cut short when long: the whole of it on hover
  const line = document.createElement('div');
  line.className = 'line';
  const label = document.createElement('span');
  label.textContent = text;
  const buttons = document.createElement('span');
  buttons.className = 'actions';
  if (inline) label.append(' ', button({ ...inline, link: true }, song));
  for (const a of actions) buttons.append(button(a, song));
  line.append(label, buttons);
  song.replaceChildren(t, ...(text || actions.length ? [line] : []));
  song.classList.toggle('stacked', actions.length > 1);
  song.hidden = false;
  songHasActions = actions.length > 0 || !!inline;
  crowd();
}

/** The song row has buttons, or the reset confirmation is open: the star line steps aside so the popup stays within its 600 px. */
let songHasActions = false;
function crowd() {
  document.body.classList.toggle('crowded', songHasActions || !$('#confirm').hidden);
}

const FROM: Record<string, MessageKey> = { found: 'lyricsFrom', upgraded: 'syncedFrom', restored: 'restoredFrom' };

let lastPage: PageStatus | null = null;
let lastNote = '';

/** What the extension does to a song it shows as it is, or '' when it changes it. */
function plainText(c: NonNullable<PageStatus['current']>): string {
  if (c.plain === 'same') return t('alreadyIn', nameOf(current));
  if (c.plain === 'latin' && settings?.mode !== 'translated' && !settings?.allLines) return t('alreadyLatin');
  return '';
}

function renderSong(page: PageStatus, note = '') {
  lastPage = page;
  lastNote = note;
  const c = page.current;
  if (!c) { song.hidden = true; songHasActions = false; crowd(); return; }
  const title = `${c.name} · ${c.artists.join(', ')}`;
  /** Sends the song back to Spotify, or undoes that. */
  const choose = (on: boolean) => () => void ask({ sk: 'not-this-song', on, id: c.id }).then(() => refresh());
  if (page.reload) {
    const reloadNow = { label: t('reloadNow'), primary: true, run: () => { void ask({ sk: 'reload', when: 'now' }); window.close(); } };
    // A choice made for this song can be undone until the reload.
    const undo = page.reload.reason === 'choice' ? { label: t('undo'), run: choose(!c.spotifyOnly) } : undefined;
    if (page.reload.scheduled) {
      songRow(title, t('reloadsWhenEnds'), [
        { label: t('dontReload'), run: () => void ask({ sk: 'reload', when: 'cancel' }).then(() => refresh()) },
        reloadNow,
      ], undo);
      return;
    }
    const what = page.reload.reason === 'found'
      ? t('foundAfterReload')
      : c.spotifyOnly ? t('spotifysAfterReload') : t('oursAgainAfterReload');
    songRow(title, t('whichStopsMusic', note || what), [
      { label: t('afterThisSong'), run: () => void ask({ sk: 'reload', when: 'after-song' }).then(() => refresh()) },
      reloadNow,
    ], undo);
    return;
  }
  if (c.spotifyOnly) {
    songRow(title, t('showingSpotifys'), [], { label: t('undo'), run: choose(false) });
    return;
  }
  if (c.noLyrics) {
    songRow(title, note || (c.instrumental ? t('instrumentalNone') : t('noLyricsFound')), [
      {
        label: t('searchAgain'),
        run: () => {
          songRow(title, t('searchingAgain'), []);
          void ask<{ found: boolean }>({ sk: 'search-again', id: c.id }).then((r) => refresh(r?.found ? '' : t('stillNoLyrics')));
        },
      },
    ]);
    return;
  }
  if (c.ours) {
    songRow(title, t(FROM[c.ours.kind] ?? 'lyricsFrom', c.ours.source), [], { label: t('wrongLyrics'), run: choose(true) });
    return;
  }
  // Nothing on screen yet: where to look (a first-time user doesn't know).
  const text = page.linesOnScreen ? plainText(c) : t('openLyricsHint');
  songRow(title, text, []);
}

async function refresh(note = '') {
  const page = await ask<PageStatus>({ sk: 'page-status' });
  if (page?.pageSeenAt) renderSong(page, note);
}

async function renderStatus() {
  tab = await spotifyTab();
  const [page, health] = await Promise.all([ask<PageStatus>({ sk: 'page-status' }), call('health', {}).catch(() => null)]);
  const sources = { lrclib: 'LRCLIB', ytm: 'YouTube Music', google: 'Google Translate' } as const;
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
async function renderStorage() {
  let sync = 0;
  try {
    const area = chrome.storage.sync as chrome.storage.StorageArea & { getBytesInUse?: (keys: null) => Promise<number> };
    sync = typeof area.getBytesInUse === 'function'
      ? await area.getBytesInUse(null)
      : new TextEncoder().encode(JSON.stringify(await chrome.storage.sync.get(null))).length;
  } catch { /* shown as 0 */ }
  const local = await call('storage', {}).catch(() => null);
  $('#storage-info').textContent = t('storageInfo', kb(sync), local ? kb(local.bytes) : t('unknown'));
}

const clear = $<HTMLButtonElement>('#clear');
const announce = (text: string) => { $('#announce').textContent = text; };
let armed = false;
const disarm = () => { armed = false; clear.classList.remove('armed'); };
clear.addEventListener('click', async () => {
  if (!armed) {
    armed = true;
    clear.classList.add('armed');
    clear.textContent = t('clickAgain');
    announce(t('clickAgain'));
    setTimeout(() => { if (armed) { disarm(); clear.textContent = t('clearCache'); } }, 4000);
    return;
  }
  disarm();
  clear.disabled = true;
  await call('clearCache', {}).catch(() => null);
  clear.textContent = t('cleared');
  announce(t('cleared'));
  void renderStorage();
  setTimeout(() => { clear.disabled = false; clear.textContent = t('clearCache'); }, 1500);
});

const confirmBox = $('#confirm');
const showConfirm = (on: boolean) => {
  confirmBox.hidden = !on;
  crowd();
  if (on) $<HTMLButtonElement>('#confirm-cancel').focus();
};
$('#reset').addEventListener('click', () => showConfirm(confirmBox.hidden));
$('#confirm-cancel').addEventListener('click', () => { showConfirm(false); $('#reset').focus(); });
confirmBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { showConfirm(false); $('#reset').focus(); } });
$('#confirm-reset').addEventListener('click', async () => {
  showConfirm(false);
  await Promise.all([resetSettings(), call('clearCache', {}).catch(() => null)]);
  render(await loadSettings());
  void renderStorage();
});

// Shown whole: once the settings, the status, the storage line and the song's colours are in (at most 300 ms;
// past that, whatever is still on its way arrives on screen).
const REVEAL_MS = 300;
void Promise.race([
  Promise.allSettled([settingsShown, renderStatus(), renderStorage(), coloursShown]),
  new Promise((r) => setTimeout(r, REVEAL_MS)),
]).then(() => {
  // Styles worked out with the real values, still without transitions, before turning them on:
  // otherwise the switches would slide from their defaults.
  void document.body.offsetHeight;
  document.documentElement.classList.remove('loading');
});

// Dev builds: the dev kit reads this popup's text and closes it (src/devkit/background.ts).
if (DEVKIT) {
  chrome.runtime.onMessage.addListener((msg: { skDevPopup?: string } | undefined, _sender, reply: (r: string) => void) => {
    if (msg?.skDevPopup === 'text') reply(document.body.innerText.replace(/\s*\n\s*/g, ' | '));
    else if (msg?.skDevPopup === 'close') { reply('closing'); setTimeout(() => window.close(), 0); }
    return false;
  });
}

$('#version').textContent = `v${chrome.runtime.getManifest().version}`;
$('#shortcuts').addEventListener('click', (e) => {
  e.preventDefault();
  // Firefox opens its shortcut settings directly (a page tab may not be opened for about:addons);
  // Chrome and Edge have a page for them.
  const commands = chrome.commands as typeof chrome.commands & { openShortcutSettings?: () => Promise<void> };
  if (navigator.userAgent.includes('Firefox')) void commands.openShortcutSettings?.();
  else void chrome.tabs.create({ url: navigator.userAgent.includes('Edg/') ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts' });
});
