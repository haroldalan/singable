# Store listings: Singable (formerly Spotify Karaoke)

What to paste into each store's dashboard with the next store update. The store ids don't change,
so users, ratings and reviews stay. The positioning behind the words is in
[positioning-checklist.md](positioning-checklist.md): Indian songs first, then K-pop and J-pop;
romanization first, then translation, then the real script.

## Chrome Web Store and Edge Add-ons

**Name** (from the manifest, 52 characters):

> Singable – Romanized & Translated Lyrics for Spotify

**Summary** (from the manifest, 127 of 132 characters):

> Spotify lyrics in letters you can sing and words you understand, the real script restored: Indian songs, K-pop, J-pop and more.

**Description:**

> Every song, singable.
>
> Love a Tamil song but speak Hindi? A Telugu hit you can't read a word of? A K-pop chorus you can only
> hum? Spotify shows Indian songs in English letters, spelled every which way, and K-pop or J-pop in a
> script you may not read at all. Singable fixes that inside Spotify's own lyrics view, line by line as
> the song plays.
>
> ROMANIZED: SING ALONG IN ANY SCRIPT
> Every line in Latin letters you can sing, with the original beneath it. Spelled the way fans write
> lyrics, not like a dictionary. Hindi, Tamil, Telugu, Malayalam, Kannada, Punjabi, Bengali and the
> other Indian languages; Korean; Japanese, read word by word as it's sung; Chinese pinyin; Russian,
> Thai, Arabic and more.
>
> TRANSLATED: UNDERSTAND EVERY LINE
> Each line in your language, into any of over 130. In 20 languages, among them English, Hindi, Tamil,
> Telugu, Malayalam and Kannada, AI translations take over: more natural, especially for Indian songs.
>
> THE REAL SCRIPT, RESTORED
> When Spotify shows a Hindi, Tamil or Punjabi song in English letters, Singable finds it in its own
> script and Spotify shows that instead, checked line by line to be the same song.
>
> AND MORE
> • All three lines at once: romanized, original and translated.
> • Lyrics for songs Spotify has none for, synced and credited.
> • Wrong lyrics? One click sends a song back to Spotify's own, with Undo.
> • Spotify stays Spotify: its highlighting, scrolling, click-to-seek and colours.
> • Switch with the on-page switcher, the popup, or the O, R and T keys.
>
> HOW TO USE IT
> Open open.spotify.com in this browser (same account, same playlists), play a song and click
> Spotify's Lyrics button. Works with Spotify Free and Premium. Not for Spotify's desktop or mobile apps.
>
> FREE AND PRIVATE
> Free and open source. No account, no analytics, nothing about you sent to the developer. Song
> details go to LRCLIB and YouTube Music to find lyrics; lyric lines go to Google Translate and
> Singable's translation server to translate them. Every request is listed in the privacy policy.
>
> Formerly Spotify Karaoke: same extension, same settings, updated in place.
>
> Singable is an independent open-source project, not affiliated with or endorsed by Spotify AB.
> Spotify is a trademark of Spotify AB.

**Category:** keep the current one (Chrome: Functionality & UI; Edge: Entertainment).

## Firefox Add-ons

**Name** (set on the listing, at most 50 characters; the manifest says just "Singable"):

> Singable – Romanized & Translated Lyrics

(40 characters. "for Spotify" doesn't fit with both words; the summary says Spotify first.)

**Summary** (at most 250 characters):

> Sing along to any song on Spotify's web player: Indian songs, K-pop, J-pop and more in letters you can sing, translated into your language, and shown in their own script. Formerly Spotify Karaoke.

**Description:** the same as Chrome's.

**Categories:** keep Language Support and Photos, Music & Videos.

## Images

Ready in `../store-assets-singable/` (beside this repository, like `store-assets-4.0.0`):
`chrome-and-edge/` (six 1280 × 800 screenshots, `marquee-1400x560.png`, `small-tile-440x280.png`),
`firefox/` (the same six screenshots) and `github-social-preview.png`. Upload the screenshots in
this order, replacing the old ones:

1. **"Every song, singable."** A Tamil song with all three lines. The one most people see.
2. **"Understand every line."** A Telugu song translated into English.
3. **"K-pop and more, in letters you can sing."** A Korean song romanized.
4. **"Your songs in their own script."** A Hindi song restored to Devanagari.
5. **"Lyrics Spotify doesn't have."** Lyrics found on LRCLIB, credited "LRCLIB · Singable".
6. **"Your lyrics, your way."** The popup.

They are captures of the real extension on Spotify (tools/live), cropped to the lyrics, placed on
the templates in `tools/brand/` and rendered by the same harness (`ctl shotTab` on the template
with `#h=…&s=…&img=…`). The banner, marquee and social preview are `tools/brand/banner.html`
(made-up lines, never a song's), the tile `tools/brand/tile.html`, the icon `tools/brand/icon.swift`.

## Claims to keep out

- "Beats Google" or numbers from the AI tests: they were judged by Claude, not native speakers.
- "Spotify can't translate": Spotify translates on its mobile apps.
- "Official", "for Spotify users by Spotify", Spotify's green or logo as ours.
