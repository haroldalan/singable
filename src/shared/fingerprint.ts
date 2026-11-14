// A song's fingerprint: a one-way hash of its lines. The translation server finds a song's
// translation by it (server/src/core.ts computes the same one), so the extension can ask
// "is this song translated?" when its lyrics load without sending the lines.

/** A line as both sides compare it: however it was spaced. (The server's normalizeLine is the same.) */
export function normalizeLine(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** SHA-256, in hex, of the song's normalized lines joined by line breaks. */
export async function fingerprint(lines: string[]): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lines.map(normalizeLine).join('\n')));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
