# AI translations: test checklist

The feature: Google's translation shows first, and the translation server's (DeepSeek, cached for
everyone) replaces it line by line when it arrives. Run in the live harness
(`node tools/live/driver.mjs .output/chrome-mv3-devkit`) unless a row says otherwise.
Status: ✅ pass · ❌ fail (then fixed, see the note) · ⚠️ works with a caveat · ⏳ not run.

## Translation

| # | Case | Expect | Status | Notes |
|:--|:--|:--|:--|:--|
| A1 | Tamil song, Spotify's own lyrics, Translated mode | Google first, then AI; English as the main line | ✅ | Tamil, restored script: Google at 1.6 s, AI at 7.9 s (2026-11-11) |
| A2 | Hindi song shown romanized by Spotify, original script restored | AI lines on the right lines | ✅ | Covered by A1 and two Hindi songs (restored copies): AI lines on the right lines |
| A3 | Korean song with English verses | English lines left as they are; no words moved between lines | ✅ | BTS: English line left untranslated; no drift |
| A4 | Japanese song | No words moved between lines | ❌→✅ | IU and Pretender swapped neighbouring lines. Fixed: prompt v2 ("as if shown alone") and `src/shared/align.ts` (swaps put back against Google's line-by-line translation) |
| A5 | Spanish song (Latin script, not English) | AI asked and shown | ✅ | Despacito: 76 lines, AI in 11 s |
| A6 | English song | No request to the server | ✅ | Ed Sheeran: settled on the device in under 1 ms, nothing sent |
| A7 | Song Spotify has no lyrics for (ours, from LRCLIB or YouTube Music) | AI shown on our lyrics | ✅ | Give U the Universe (Song Ha Young): YouTube Music credits "Hayoung Song", which 4.0 rejected as another artist (found and fixed 2026-11-11, `match.ts`); now LyricFind via YouTube Music, synced, AI shown 2.6 s after play. Thangapoovey (synced copy from LRCLIB over Spotify's unsynced lyrics) also passes |
| A8 | Unsynced lyrics | AI shown | ✅ | Thangapoovey (Spotify unsynced, upgraded to synced from LRCLIB); translation doesn't depend on timings |
| A9 | Instrumental, or mostly ♪ | Nothing asked, nothing breaks | ✅ | Instrumental: no lyrics, nothing sent |
| A10 | AI and Google asked at the same time | Both requests start together; whichever comes first shows, AI wins | ✅ | Log shows both requests starting at the same moment |

## Settings

| # | Case | Expect | Status | Notes |
|:--|:--|:--|:--|:--|
| B1 | AI translations off, then on, mid-song | Google's at once, then the AI's at once; nothing asked | ✅ | Fingerprints flip both ways, nothing asked |
| B2 | Romanized mode, then Translated | Nothing asked in Romanized; asked on switching | ✅ | Nothing in Romanized; AI 5.5 s after switching |
| B3 | All three lines | The translation line is the AI's | ✅ | |
| B4 | Translate into French, then back to English | No AI for French; AI back for English without asking again | ✅ | French: nothing sent (answered on the device), Google's French shown; English: AI lines back without asking |
| B6 | Translate into a language the server doesn't serve (2026-11-23: the server decides, the extension has no list) | Asked once, remembered for a day; Google's shown; the popup says so | ✅ | Spanish against the deployed server (English only): one lookup, 422, `ai-unserved:es` kept, Google's Spanish on screen, popup: "Not into Spanish yet: showing Google's" |
| B7 | Translate into a language the server serves | Google first, then the AI's | ✅ | Spanish against a local server serving every language: Google's Spanish, then the AI's over it |
| B5 | Original mode | Nothing asked | ✅ | No translation shown |

## Failures

| # | Case | Expect | Status | Notes |
|:--|:--|:--|:--|:--|
| C1 | Server unreachable | Google's stays; no errors on screen; held off, then asked again later | ✅ | Google stays; later asks answered on the device in 2-4 ms; popup status line unaffected |
| C2 | Daily budget used (429 + Retry-After) | Google's stays; no more requests until then | ✅ | Local server with DAILY_OUTPUT_TOKENS=0: two requests in flight, then none |
| C3 | Per-listener limit | Same as C2 | ✅ | Local server with DAILY_SONGS_PER_VISITOR=0 (backlog version): 429, Google stays, next song not sent |
| C4 | Song too long for the server (413) | Remembered for that song only | ⚠️ | Unit-tested only |

## Places

| # | Case | Expect | Status | Notes |
|:--|:--|:--|:--|:--|
| D1 | Spotify's small lyrics card | AI lines there too | ✅ | Lyrics preview card switches with the setting |
| D2 | Mini player (picture-in-picture) | AI lines there too | ⚠️ | Corrected 2026-12-20: Spotify's web player has no mini player for any account (its code is there, switched off by the flag `enablePiPMiniPlayer`; the desktop app has one). Original note: Spotify offers its mini player to Premium accounts only, and the test account is a free one (that, not the window's size, is why the button never showed; checked at an emulated 2400 px, 2026-11-23). Our half works: a picture-in-picture window opened from Spotify's page with the song's lyric lines in it got the style and the translations (60 of 63 lines, AI Spanish as the main line). Spotify's own mini player markup is still unseen. Update 2026-12-21: Spotify's web Miniplayer went live (no lyrics in it); ours now takes its place, see docs/mini-player-findings.md |
| D3 | Popup | Switch shown, wording right, status fine | ✅ | Switch and wording right (screenshot 2026-11-11) |

## Browsers, lifecycle, load

| # | Case | Expect | Status | Notes |
|:--|:--|:--|:--|:--|
| E1 | Firefox build | Server accepts moz-extension; AI shown | ✅ | Firefox dev build: AI shown, server accepts moz-extension |
| F1 | Clear cache | AI translations come back, from the server's cache | ✅ | After Clear cache and a prompt change, songs came back from the server |
| G1 | Skipping quickly through a playlist | No burst of repeated requests; counts as expected | ✅ | 6 skips: 7 AI requests, one per song, all done, no busy errors |

## Server

| # | Case | Expect | Status | Notes |
|:--|:--|:--|:--|:--|
| S1 | Cached song, same data centre | From the edge cache (`x-source: edge`) | ✅ | 2026-11-11: about 90 ms on an open connection, SIN |
| S2 | Stats | Every outcome counted (`npm run stats`) | ✅ | |

## Found and fixed while testing (2026-11-11)

- **Lines swapped between neighbours** (Korean, Japanese): see A4.
- **One bad AI answer paused AI for every song** for a minute, and the whole song was refused
  for one empty line. Now a few unusable lines just fall back to Google's, the reason is
  logged (counts only, no lyrics), and a song the AI answers badly is skipped on its own for
  six hours.
- **Google's answer re-asked the AI at once** after the server said it was busy (a retry
  storm in the making). The AI is now asked again only when the song is seen again.
- **The AI service takes two requests at a time**; one listener sends three or four (Spotify
  prefetches). The server now waits for a busy AI (1.5 s, then 4 s) before giving up.
- **Prompt changes didn't reach songs cached on the device** for 60 days. Now 7 days.
- **Missing lyrics for artists whose names are written another way** (not AI-specific): YouTube
  Music's "Hayoung Song" for Spotify's "SONG HA YOUNG (fromis_9)" failed the artist check, so
  4.0 found no lyrics where 3.1.5 (which took the first result unchecked) did. The artist
  check now ignores spacing, word order and a bracketed group name.

## Quality on less popular songs (2026-11-11)

Blind comparison, judged by Claude (not a native speaker of these languages; weakest on
Telugu and Malayalam), of 11 recent or less-known songs: what a listener sees now (prompt v2
plus the swap check) against the extension's Google translation. The AI won all 11:

| Language | Songs | AI's margin |
|:--|:--|:--|
| Tamil | Chikitu, Thangapoovey | huge, large |
| Telugu | Kurchi Madathapetti, Chuttamalle | huge, huge |
| Malayalam | Illuminati | large |
| Hindi | Saiyaara, Kasoor | moderate, small |
| Punjabi | With You | clear |
| Japanese | Saikai, Tabun | moderate, moderate |
| Korean | Welcome to the Show | small |

Each song took 0.6 to 1.9 s. AI faults seen: wrong senses of single words (a Hindi word for
"echoes" read as "forever"; a Telugu line about a breath), names glossed oddly, and once (the
Korean song) meaning moved between two lines in a way the swap check can't catch, because
Google's lines didn't overlap with either. Google's faults were far more frequent and worse:
sound-alike nonsense on Tamil, Telugu and Malayalam ("squirrel" for "elder brother").

## Into languages other than English (2026-11-23)

Made-up lines (four eight-line verses: English, Korean, Spanish, Hindi), never a song's lyrics,
through a local copy of the server. Judged by Claude, not a native speaker of most of these.

**Blind, against Google's:** 26 pairs (English into Spanish, Portuguese, French, German, Hindi,
Tamil, Japanese, Korean, Indonesian, Arabic, Russian, Turkish and Chinese; Korean into six of
them; Spanish into four; Hindi into three). The AI's was preferred in 25: idioms by their sense
("don't hold your breath" as "don't wait"), one way of addressing the listener throughout, the
singer in the first person where Google wrote an infinitive or an imperative. Three were close
(Turkish; French, where the AI made a gender mistake; Tamil from Hindi, where Google had the
better idiom on one line). The one loss: Korean into Japanese came back in Chinese.

**That fault, measured** (the prompt as it was, 3 tries a verse): Korean into Japanese wrong 4 of
12 (Chinese, or Latin letters), Chinese into Japanese 6 of 6 and into Korean 6 of 6 (the lines
given back unchanged), Japanese into Korean 3 of 3 (Chinese), Urdu in Latin letters 3 of 6.
With one sentence added to the prompt (which script to write in, whatever language the line is
in): 0 of 12, 0 of 6, 3 of 6, 0 of 3, 0 of 6. What is left is caught by the server
(`inTargetLanguage` in `server/src/languages.ts`): an answer that changes nothing, or isn't in
the target language's letters, is asked for again and never kept, so the listener keeps Google's.
Chinese into Korean still fails this way most of the time. A song given up on after three tries is
remembered by its key for a week and refused at once meanwhile (409), so it costs the AI six
calls a week, not six for every listener who opens it (checked on the local server: refused in
6 ms, the AI not asked).

**Every language the extension offers** (one English verse into all 133, the prompt as it was):
132 answered every line in the language's script; Serbian came in Latin letters (accepted:
Serbian is written both ways). Two differ from Google's choice of script: Konkani (Latin, where
Google writes Devanagari) and Meiteilon (Bengali script, where Google writes Meetei Mayek).
Nobody judged how well the smaller languages read; several answers were visibly shortened
(Guarani, Quechua, Sanskrit, Tatar). Hence `TARGETS` in `server/wrangler.jsonc` lists the
languages checked blind, plus Traditional Chinese, and not `*`.

### Whole real songs, the prompt as committed (2026-11-23)

Eight songs through the extension's own code in the test Chrome (`__skDev.both`: the
background's Google translation and its AI translation of the song's lines, the AI from a local
copy of the server), into 20 pairs of languages, each read blind over about fifteen lines
spread through the song. Judged by Claude. No lyrics are kept here.

| Song's language | Into | Preferred |
|:--|:--|:--|
| English (two songs) | Spanish, Hindi, Chinese, Portuguese, Arabic, Turkish | AI in all six: small for Spanish, large for the rest |
| Korean | Japanese, Spanish, English | AI: huge, large, small |
| Japanese | Korean, Indonesian | AI: huge, moderate |
| Spanish | French, German | AI: large, moderate |
| Hindi | Tamil, Russian, English | AI: huge in all three |
| Mandarin | Korean, Japanese | AI: large in both |
| Tamil, as Spotify serves it (romanized) | English, Hindi | English: AI (Google gave nothing). Hindi: a tie, both only respelled the romanized words |
| Tamil, original script restored | English, Hindi | AI: huge; large (but it got the refrain wrong) |

AI preferred in 21 of 22, one tie, Google in none. Every answer was in the target language's
script, every worded line had a translation, and no neighbouring lines came back swapped.
Korean into Japanese and Chinese into Korean, the pairs that failed on short made-up verses,
came through on whole songs. Google's typical faults: a word taken for another (a tree read as
a pulse, "night" as "rain", a drug withdrawal as a bank withdrawal), formal and familiar
address mixed in one song, the opposite meaning on negations. The AI took 1.5 to 14 s a song,
Google 0.1 to 1.5 s.

AI faults seen: a word brought over from the line before (Spanish into French and German, one
line); a refrain mistranslated, so the mistake repeats (Tamil into Hindi); small slips of sense
on single lines (Mandarin into Japanese and Korean); and romanized Tamil it could only guess
at. That last case is what a listener gets when the original script can't be restored in time.

On screen: the Korean song playing with Japanese as the target showed the AI's Japanese on all
59 worded lines, none of Google's.

Not checked: songs judged by native speakers, and more than one song per pair.

### Telugu, Malayalam, Kannada, Italian, Vietnamese (2026-11-23)

The same way, with the server's code as committed after the fixes below: seven songs into 17
pairs (English into all five; Tamil and Hindi into the three South Indian languages; Korean
into Vietnamese and Italian; Spanish into Italian; Japanese into Vietnamese). AI preferred
in 17 of 17: huge from Tamil and Hindi (Google read a tree as a pulse and "night" as "rain"
again), large from English (Google took "out of the blue" for the colour in Telugu and
Kannada, and a drug withdrawal for a bank's in Italian and Vietnamese), moderate for Italian
from English and Spanish. All in the right script, no line missing. AI slips: Tamil into
Kannada kept a few Tamil-sounding words that mean something else in Kannada; Hindi into
Malayalam named the wrong plant. Added to `TARGETS`.

### The two faults seen on real songs, and what was done (2026-11-23)

**A word brought over from the line before.** "...crying for me they saw you" / "For me
they saw you": the second line came back with the crying in it, in 12 of 16 tries into
French, German, Italian and English. It is a line that only repeats part of its neighbour,
translated right after it. Such lines are now put to the AI at the end of the request
(`askOrder` in `server/src/core.ts`): right in 15 of 16, and through the whole server in
Italian, Portuguese and English. Tried and dropped: asking them first (who does what to whom
came out wrong, 8 of 8 in French and German), and a second pass in which the AI checks its
own lines. That pass fixed the fault only when the line sat late in the list it was given
(8 of 8 in one order, 0 of 8 in another); made to state each line's meaning first it restyled
good lines; one line at a time it changed 31 of 71 good lines and swapped "me" and "you" in
7 of 16.

**A refrain mistranslated, so the mistake repeats.** Tamil into Hindi gave the refrain
either the wrong sense (once) or, far more often (7 of 7 later tries), the Tamil words
spelled in Devanagari. The second is told on the device: a "translation" that sounds the
same as its line when both are romanized is not taken, and Google's line shows for it
(`src/background/text/respelled.ts`). The first is not caught: nothing found tells a wrong
word from a right one without a reader who knows both languages.

**Deployed again 2026-11-23** (20 languages, lines asked in the new order, the request tally),
and checked against the deployed server from the test Chrome: lookups answer 200 for all 20
languages and 422 for others (Dutch, Bengali); an English song came back in Telugu and
Italian, a Korean one in Vietnamese and Malayalam, a Hindi one in Kannada, each in its script
with no line missing, in 5 to 11 s; the Spanish song's fragment line came back without the
borrowed word in French and in German; about 1,600 test requests added 29 to the day's
`requests-1-in-50` (times 50: 1,450).

### Other checks that day

- **Romanized lines while their original script is looked for** are no longer translated:
  with the lyric sources slowed in the test Chrome (dev kit `breakNetwork`), Spotify's
  romanized Tamil lines were held with nothing asked, then replaced, and only the Tamil-script
  lines were translated. On time (2 s), the original script alone is translated, as before.
- **"Translation isn't available right now"** with Google made unreachable: shown with the
  switcher hidden, with it shown, and with all three lines on; no line marked as waiting; gone
  once Google answered. Chrome and Firefox.
- **The waiting effect in Firefox 160:** with Google slowed, 60 worded lines marked from 49 ms
  until the translation came at 2.7 s; the main line animated (0.3 s delay, 1.4 s), the
  original beneath it still.

**Deployed 2026-11-23** (English and the 14 languages in `TARGETS`). Checked against the
deployed server from the test Chrome: lookups answer 200 for each served language and 422 for
others (Italian, Telugu); a Korean song came back in Spanish and in Japanese (kana), a Hindi
song in English and Tamil, an English song in Hindi, in 3 to 6 s each with no line missing;
Italian was refused once and remembered on the device; a Korean song played with Spanish as
the target showed Spanish on all 60 worded lines, found by fingerprint in about 0.1 s.

## Matching songs across services (2026-11-11)

Not AI-specific: how a Spotify track is matched to YouTube Music and LRCLIB, for missing
lyrics and the original script. Now (`src/background/lyrics/match.ts`, `ytm.ts`):

1. **By ISRC first** on YouTube Music: the exact recording, however its title and artists are
   written. The top result counts only if its length is within 3 s and its title or artist
   agrees at all: a code YouTube Music doesn't know still returns something (often junk).
2. **By title and artist** otherwise (and always for LRCLIB): every candidate scored, the best
   one taken; names compared across scripts once both are in Latin letters (the extension's own
   romanizers for Indian scripts); the old strictness kept unless the lengths agree within 2 s.
3. Fixed along the way: name cleanup dropped vowel signs from Indian scripts.

Coverage, 180 songs (20 each: Tamil, Hindi, Telugu, Malayalam, Punjabi, Korean, Japanese,
Spanish, English; from Deezer's public playlists, a stand-in for Spotify's catalogue), released
4.0.0 matching against the new, on the same answers:

| | 4.0.0 | New |
|:--|:--|:--|
| Lyrics found (any source) | 178 | 178 |
| Found on YouTube Music (licensed, timed to the release) | 163 | 168 |
| Songs lost | | 0 |
| A different YouTube Music song picked | | 4, each the exact recording by ISRC where 4.0.0 took another version (radio edit, unofficial upload, other cut) |
| Matched by ISRC | | 119 (Hindi 18, Punjabi 18, Telugu 17, Tamil 15, English 15, Korean 14, Malayalam 14, Japanese 8, Spanish 0) |

61 ISRC top results were rejected, most of them unrelated songs: the length-and-name check
is essential. Spanish (older catalogue) and Japanese ISRCs are rarely known to YouTube Music.
Give U the Universe (Song Ha Young): ISRC unknown to YouTube Music, found by name; lookup 1.2
to 1.5 s in the browser.
