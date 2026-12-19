# Chrome Web Store: the Privacy practices tab

Answers to paste into the developer dashboard (Store listing > Privacy practices) for the
update that brings AI translations. They say what `PRIVACY_POLICY.md` says; if one changes,
change the other. Edge's Partner Center asks the same questions in other words: the same
answers serve. Firefox reads its answer from the manifest (`data_collection_permissions:
websiteContent`), and asks existing users to agree when they update.

## Single purpose

> Shows Spotify's lyrics in Spotify's web player romanized and translated, line by line, and
> finds lyrics for songs Spotify has none for.

## Permission justifications

**storage**

> Keeps the user's settings (which line is the main one, the language to translate into) and
> a cache of lyrics, romanizations and translations already fetched, so a song played again
> needs no request.

**unlimitedStorage**

> The cache of lyrics, romanizations and translations is kept on the device and can pass the
> default quota for someone who listens to many songs. Entries expire on their own and the
> popup has a Clear cache button.

**scripting**

> Used once, when the extension is installed or updated: adds its content scripts to Spotify
> tabs that are already open, so they work without a reload. Never used on any other site.

**declarativeNetRequestWithHostAccess**

> Sets request headers on the extension's own background requests to YouTube Music, Google
> Translate and LRCLIB (the headers those services expect from their apps), and removes the
> extension's Origin, Referer and any cookies from them, so the user's Google or YouTube
> sign-in never travels with a request. It applies to no tab and no other site.

**Host permission: open.spotify.com**

> The extension works inside Spotify's web player: it reads the lyrics Spotify loads and
> changes how each line is drawn.

**Host permissions: lrclib.net, music.youtube.com**

> Looked up for lyrics when Spotify has none for a song, has only unsynced ones, or shows a
> song romanized: the song's title, artist and length are sent, nothing about the user.

**Host permission: translate.googleapis.com**

> Translates the lyric lines into the language the user chose, and romanizes scripts that
> have no romanizer on the device.

**Host permission: cdn.jsdelivr.net**

> Downloads a Japanese dictionary (data, about 18 MB) the first time a Japanese song needs
> romanizing. It is data read by the bundled romanizer, not code.

## Remote code

> No, I am not using remote code.

All JavaScript is in the package. The Japanese dictionary from jsDelivr is data files.

## Data usage

Tick **Website content** only.

> Website content: the lyric lines of the song on Spotify's page are sent to Google Translate
> to be translated and romanized, and, when AI translations are on (the default; a switch in
> the popup turns them off), to Singable's own translation server, which sends them to
> an AI model and keeps the translation so the next listener of that song gets it without
> sending the lines. A song's title, artist and length (and its ISRC code) are sent to LRCLIB,
> YouTube Music and Unison to find lyrics, and to Unison for word-by-word timing while Word by
> word is on. For a song none of those has, its title, artist and length go to Singable's
> server, which looks it up on NetEase Cloud Music. None of it is tied to the user: no
> account, no identifier, no cookies.

Left unticked, and why:

- **Personally identifiable information, authentication information, personal
  communications, health, financial:** nothing of the kind is read or sent.
- **Location (which includes IP address):** your call. No address is stored anywhere. The
  translation server limits each listener's daily use by a salted hash of the address that
  changes every day and is deleted the next. I would leave it unticked and let the privacy
  policy's description stand; tick it if you would rather over-declare.
- **Web history, user activity:** the extension runs only on open.spotify.com and records
  nothing of what the user does there. The songs played are not logged; a song's lyrics pass
  through to be translated and are not linked to anyone.

## Certifications

Tick all three:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single
  purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

The transfers above (Google Translate, the translation server and its AI providers, LRCLIB,
YouTube Music, Unison, NetEase through the server) are the item's purpose itself, which is the approved use case.

## Privacy policy URL

> https://haroldalan.github.io/singable/PRIVACY_POLICY.html

(The GitHub Pages address: the store's crawler times out on github.com's own file pages.)

## Store description

Where the listing mentions translation, it can now say: translated by Google Translate, and
by AI (more natural) into English and nineteen other languages: Spanish, Portuguese, French,
German, Italian, Hindi, Tamil, Telugu, Malayalam, Kannada, Japanese, Korean, Vietnamese,
Indonesian, Arabic, Russian, Turkish, and Chinese (Simplified and Traditional).
