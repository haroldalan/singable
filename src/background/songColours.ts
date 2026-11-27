// A Spotify tab's song colours (src/content/colours.ts): its toolbar icon is drawn in them,
// as a setting of that tab alone, so every other tab keeps the neutral icon; and they are kept
// in storage.session for the popup, which takes them when it opens and while it is open.
// A tab with no song goes back to the neutral icon.
import { drawMark } from '../shared/mark';
import { coloursKey, iconPalette, type Palette } from '../shared/palette';

function iconData(p: Palette): Record<string, ImageData> {
  const out: Record<string, ImageData> = {};
  for (const size of [16, 32]) {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d')!;
    drawMark(ctx, size, p);
    out[size] = ctx.getImageData(0, 0, size, size);
  }
  return out;
}

export async function setSongColours(palette: Palette | null, sender: chrome.runtime.MessageSender): Promise<true> {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return true;
  const icons = chrome.runtime.getManifest().icons ?? {};
  try {
    if (palette) await chrome.action.setIcon({ tabId, imageData: iconData(iconPalette(palette)) } as unknown as chrome.action.TabIconDetails);
    else await chrome.action.setIcon({ tabId, path: icons as Record<string, string> });
  } catch (e) {
    console.warn('[spotify-karaoke] toolbar icon:', e);
  }
  if (palette) await chrome.storage.session.set({ [coloursKey(tabId)]: palette });
  else await chrome.storage.session.remove(coloursKey(tabId));
  return true;
}

export function forgetTab(tabId: number): void {
  void chrome.storage.session.remove(coloursKey(tabId)).catch(() => {});
}
