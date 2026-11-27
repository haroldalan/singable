// The language a song's lyrics are in, for romanizing and translating them. Spotify tags the
// lyrics by how they are written ("zh-Hant" for Cantopop, which is mostly written in standard
// Chinese) and the track by what is sung ("yue"): for Chinese, what is sung decides how a line
// is read (Jyutping, not pinyin). Seen live on Eason Chan's 富士山下, 2026-11-28.

const CHINESE_SPOKEN = new Set(['yue', 'cmn', 'nan', 'hak', 'wuu']);

/** The lyrics' own tag, made more exact by the track's language when that is a Chinese one. */
export function sungLanguage(lyricsTag: string | null, trackLanguages: readonly string[] | undefined): string | null {
  const base = (lyricsTag ?? '').toLowerCase().split(/[-_]/)[0];
  const sung = trackLanguages?.find((l) => CHINESE_SPOKEN.has(l.toLowerCase()));
  if (sung && (base === 'zh' || base === '' || CHINESE_SPOKEN.has(base))) return sung.toLowerCase();
  return lyricsTag;
}
