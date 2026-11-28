// The credit some lyrics come with, in Spotify's own footer under the lyrics. Unison asks every
// app that shows its lyrics to credit "Unison" and the person who submitted them, both linked
// (its song page, where a listener can vote on, report or fix a line, and the submitter's
// page). The page gives Spotify the footer text "Unison · Name · Singable" (spotifyFormat.ts
// creditFor), so Spotify draws "Lyrics provided by Unison · Name · Singable"; here the two
// names in it become links and the name is said to be the submitter's, in the listener's
// language: "Lyrics provided by [Unison] · submitted by [Name] · Singable". Checked on every
// pass: Spotify redraws its footer, and the links are put back when it does. Only lyrics shown
// from Unison are credited (its licence: "wherever you show the lyrics"); its word timing laid
// onto other lyrics is not.
import type { LyricsCredit } from '../shared/types';
import { t } from '../shared/i18n';

export const CREDIT_ATTR = 'data-sk-credit';

function link(doc: Document, text: string, href: string): HTMLAnchorElement {
  const a = doc.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = text;
  return a;
}

/** "submitted by [Name]" as nodes (the message's {1} as a link). */
function submittedBy(doc: Document, by: string, href?: string): (string | Node)[] {
  if (!href) return [t('submittedBy', by)];
  const [before, after = ''] = t('submittedBy', '\u0001').split('\u0001');
  return [before, link(doc, by, href), after];
}

/**
 * Links the credit in Spotify's footer of the lyrics in `container` (the lyrics view), for
 * lyrics from `source` with `credit`; does nothing without one, or when the footer isn't
 * there (yet).
 */
export function linkCredit(container: Element | null, source: string, credit: LyricsCredit | null, doc: Document = document): void {
  if (!container || !credit) return;
  const plain = credit.by ? `${source} · ${credit.by} · Singable` : `${source} · Singable`;
  const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const at = n.data.indexOf(plain);
    if (at < 0 || n.parentElement?.closest(`[${CREDIT_ATTR}]`)) continue;
    const span = doc.createElement('span');
    span.setAttribute(CREDIT_ATTR, '');
    span.append(
      link(doc, source, credit.url),
      ...(credit.by ? [' · ', ...submittedBy(doc, credit.by, credit.byUrl)] : []),
      ' · Singable',
    );
    const rest = n.splitText(at);
    rest.data = rest.data.slice(plain.length);
    rest.before(span);
    return;
  }
}
