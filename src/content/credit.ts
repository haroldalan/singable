// The credit some lyrics come with, at their end: Unison asks every app that shows its lyrics
// to credit "Lyrics from Unison" and the person who submitted them, both linked (its song page,
// where a listener can vote on, report or fix a line, and the submitter's page). Spotify's own
// footer under the lyrics can't hold links, so this is a line of our own after the last lyric
// line, in the footer's quiet style; it goes when the lyrics are no longer these.
import type { LyricsCredit } from '../shared/types';
import { t } from '../shared/i18n';
import { LINE_SELECTOR } from './decorate';

export const CREDIT_ATTR = 'data-sk-credit';
/** Spotify's small lyrics card in the sidebar: no credit line there (it shows a few lines only). */
const CARD = '[data-testid="lyrics-npv-section"]';

function link(doc: Document, text: string, href: string): HTMLAnchorElement {
  const a = doc.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = text;
  return a;
}

/** "Lyrics from [Unison]. Submitted by [name]." as nodes (a message's {1} as a link). */
function creditNodes(doc: Document, source: string, credit: LyricsCredit): (string | Node)[] {
  const linked = (key: 'lyricsFrom' | 'submittedBy', text: string, href?: string): (string | Node)[] => {
    if (!href) return [t(key, text)];
    const [before, after = ''] = t(key, '\u0001').split('\u0001');
    return [before, link(doc, text, href), after];
  };
  return [...linked('lyricsFrom', source, credit.url), ...(credit.by ? [' ', ...linked('submittedBy', credit.by, credit.byUrl)] : [])];
}

/**
 * Shows `credit` after the last line of the lyrics in `container` (the lyrics view), or removes
 * it (null). Called on every pass: Spotify redraws its list, so the line is put back at the
 * end whenever it isn't there; written only when something changed.
 */
export function showCredit(container: Element | null, source: string, credit: LyricsCredit | null, doc: Document = document): void {
  const lines = container ? [...container.querySelectorAll(LINE_SELECTOR)].filter((el) => !el.closest(CARD)) : [];
  const last = lines[lines.length - 1];
  const key = credit ? `${source}\n${credit.url}\n${credit.by ?? ''}\n${credit.byUrl ?? ''}` : '';
  for (const el of doc.querySelectorAll<HTMLElement>(`[${CREDIT_ATTR}]`)) {
    if (!credit || !last || el.getAttribute(CREDIT_ATTR) !== key || el.previousElementSibling !== last) el.remove();
  }
  if (!credit || !last || last.nextElementSibling?.getAttribute(CREDIT_ATTR) === key) return;
  const line = doc.createElement('div');
  line.setAttribute(CREDIT_ATTR, key);
  line.append(...creditNodes(doc, source, credit));
  last.after(line);
}
