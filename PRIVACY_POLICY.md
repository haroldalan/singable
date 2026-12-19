# Privacy Policy: Singable (formerly Spotify Karaoke)

**Last updated:** December 20, 2026

Singable is an open-source browser extension that romanizes and translates
lyrics in Spotify's web player, finds lyrics Spotify doesn't have, and restores lyrics to
their original script. This page says what it reads, what it stores, and what it sends
where.

These lookups are always on: they are what the extension is for, so installing it is
the choice to use them. There is no setting to turn them off; remove the extension to stop
them. The one exception is AI translations, which have their own switch in the popup (on
unless you turn it off).

## What it does not do

No account, no sign-in, no analytics, no telemetry, no advertising, and nothing about
you is sent to the developer: the translation server below receives a song's lyric lines,
and the title, artist and length of a song no other source has lyrics for, never who is
listening. The extension never reads, stores or sends your Spotify login,
cookies or access tokens.

## What it reads on open.spotify.com

Inside Spotify's web player the extension reads two kinds of responses Spotify's own page
already receives: track details (title, artists, album, duration, language) and lyrics.
It also reads track details (id, title, artists, album, duration) from Spotify's other
page data, used only when the first kind is missing. It reads the lyrics shown on screen
to draw romanized and translated lines.

## What it stores on your device

| Data | Where | Kept |
|:---|:---|:---|
| Your settings (mode, language, switches), and the songs you chose "Not this song" for (Spotify ids, up to 250) | `storage.sync`: your browser syncs them across your own devices | Until you change them or press Reset data |
| Lyrics found for songs, romanized and translated lines, songs with no lyrics anywhere | `storage.local` on this device | Up to 2,000 entries, oldest dropped first; every entry has a date to leave by, 30 minutes to 90 days after it was written, and is deleted within a day of it |

Nothing stored is sent anywhere. Clear cache and Reset data in the popup remove it; so does
removing the extension.

## What it sends, and to whom

The extension sends requests straight from your browser. Like any web request, each one
reveals your IP address to the service that receives it. None of them carries cookies: a
service you are signed in to (YouTube, Google) is not told it is you.

| Service | When | What is sent |
|:---|:---|:---|
| **LRCLIB** (`lrclib.net`) | When a song starts (or is queued next) that Spotify has no lyrics for, has only unsynced lyrics for, or shows romanized; before you open the lyrics view, so they are ready | Title, artist, album, duration |
| **YouTube Music** (`music.youtube.com`) | Same as LRCLIB | The recording's code (ISRC) when Spotify gives one, and the title and first artist; then YouTube Music's own ids for the song it found. The extension presents these requests as YouTube Music's Android app, which is the only client YouTube Music gives timed lyrics to. Once a day it also reads YouTube Music's public home page (nothing is sent but the request) for the version number its web client uses |
| **Unison** (`unison.betterlyrics.org`, Better Lyrics' open database of community-synced lyrics) | Same as LRCLIB; and, while Word by word is on, when Spotify's lyrics for a song arrive, for their word-by-word timing | The recording's code (ISRC) when Spotify gives one, the title and first artist, and the duration when there is no ISRC. Unlike the requests above, this one carries the extension's own Origin (it identifies the extension, not you). When you click its links under the lyrics or in the popup, a new tab opens at Unison's page for the song or for the person who submitted its lyrics or timing |
| **NetEase Cloud Music** (`music.163.com`), through Singable's translation server | When a song starts (or is queued next) that Spotify has no lyrics for, or only unsynced ones, and none of YouTube Music, Unison and LRCLIB has a synced copy of it | To Singable's server (below): the title, first artist and duration. The server asks NetEase for songs by that title and artist, and for the lyrics of up to three of the same length, and sends them back; the extension picks the right one, if any. NetEase sees the server's address, never yours. The data centre that answered keeps the answer in its cache for up to a week (a day when NetEase has nothing), so other listeners asking about the same song get it without NetEase being asked again; nothing about the song is written to the server's database. The request adds one to the server's counts (how it was answered, nothing about the song or you) and, when NetEase is asked, counts against the per-listener limit on requests a minute, which uses the salted daily hash of your address described below |
| **Google Translate** (`translate.googleapis.com`) | When you show translations (not for a song the translation server below already has a complete translation of, except Korean and Japanese songs, whose AI translation is checked against Google's), and to romanize scripts without a local romanizer (Arabic, Hebrew, Persian, Urdu and others) or Japanese lines with a word the local dictionary doesn't know | The lyric lines (the whole song, in one request) and your target language. The extension presents these requests as Google Translate's Android app |
| **Google Translate, website widget** (`translate-pa.googleapis.com`, and its script on `translate.googleapis.com`) | Only while Google Translate above asks the extension to slow down: the backup for translations | The lyric lines and your target language. The widget's public key is read from Google's widget script, which sends nothing about you or the song |
| **Singable's translation server** (run by the developer on Cloudflare Workers; its source is in this repository's `server` folder) | When you show translations and AI translations are on. It translates into English and about twenty other languages (which ones is the server's setting); for any other language it is asked once a day, with the fingerprint below and the language, and answers that it doesn't. **As a song's lyrics load** (the song playing, or the next one Spotify loads ahead): the server is asked whether it already has that song's translation. **When a song it doesn't have is in the lyrics view**: the song is sent to be translated | As lyrics load: a one-way fingerprint (SHA-256) of the lyric lines and your target language, never the lines; the question is about no one (no address is looked at; it adds one to the server's counts, below). In the lyrics view, for a song not yet translated: the lyric lines (the whole song, in one request), your target language and the song's language. Every request, and every step of a new song's translation, adds one to the server's counts: how it was answered, the song's language and your target language (for example Tamil into English), the song's number of lines, how long it took and which AI model translated it, nothing more (no address, no fingerprint, no lines). The server keeps each song's translations, found by that fingerprint, so the next listener gets them at once, without sending the lines. A song not translated yet waits in a queue with its lines, which are deleted as soon as it is translated, or after 30 days if nobody asks for it again. A song the AI could not translate is remembered for a week by that fingerprint, without its lines, so that it isn't tried again for every listener. It keeps no IP address: for the per-listener limits (songs a day, requests a minute) and to count how many listeners asked for a song, it uses a salted hash of the address (of its network, for an IPv6 address) that changes every day, deleted the next day. To translate a song, it sends the lines (and nothing about you) to **Cloudflare Workers AI**, which runs the Gemma 4 model and keeps neither the lines nor the translation. When Workers AI's free daily allowance is used up, or it can't translate a song, the lines go instead to **Google's Gemini API**, whose free service keeps what it is sent and may use it, and have people read it, to improve Google's products |
| **LRCLIB uploader** (`lrclibup.boidu.dev`, a community tool for adding lyrics to LRCLIB) | Only when you click "Add lyrics to LRCLIB" on a song no source has lyrics for: a new tab opens at its address. The extension itself sends nothing to it | Title, artist, album and duration, in the address of the tab that opens |
| **jsDelivr** (`cdn.jsdelivr.net`) | When a Japanese song starts or is queued while romanization is wanted (Romanized mode, or All three lines): the dictionary (about 18 MB) is downloaded, then kept by the browser. Original mode downloads nothing | Nothing about you or the song: a public dictionary file is downloaded |

## Permissions

| Permission | Why |
|:---|:---|
| `storage`, `unlimitedStorage` | Your settings and the caches above |
| `scripting` | When the extension is installed or updated, adds it to Spotify tabs that are already open, so they work without a reload |
| `declarativeNetRequestWithHostAccess` | Sets the request headers of the YouTube Music and Google Translate Android apps the extension presents itself as, and leaves out the extension's Origin and Referer (which would identify the extension) and any cookies (your YouTube or Google sign-in never goes with a request) on requests to YouTube Music, Google Translate and LRCLIB, on the extension's own background requests only; never on your tabs or any other site |
| Host access to the services above and open.spotify.com | Run inside Spotify's web player and reach the listed services |

## Third parties

Their own policies apply to what they receive:
[Google](https://policies.google.com/privacy) (Google Translate, YouTube Music),
[LRCLIB](https://lrclib.net), [NetEase Cloud Music](https://music.163.com) (through the translation server), [Unison](https://unison.betterlyrics.org/about), [jsDelivr](https://www.jsdelivr.com/terms/privacy-policy-jsdelivr-net),
[Cloudflare](https://www.cloudflare.com/privacypolicy/) (the translation server's host, and Workers AI, its first AI),
[Google's Gemini API](https://ai.google.dev/gemini-api/terms) (its second).

## Source and contact

The source is public under the MIT License at
[github.com/haroldalan/singable](https://github.com/haroldalan/singable).
Questions: open an [issue on GitHub](https://github.com/haroldalan/singable/issues).
Changes to this policy are dated at the top of this page.
