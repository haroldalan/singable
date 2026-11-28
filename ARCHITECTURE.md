# Architecture

Read [PROBLEM.md](PROBLEM.md) first: it says what this is for. This page says how.

## The one idea

Spotify's web player already has a good lyrics view: synced highlighting, smooth
scrolling, click-to-seek, theming, the expanded Now Playing view. **We never rebuild it.**
We only change what goes into it and how its text is drawn:

1. **What goes in: the network.** Spotify asks two endpoints about lyrics, and both are
   plain JSON over `fetch`:
   - `spclient.wg.spotify.com/metadata/4/track/{gid}`: track metadata. `has_lyrics` is
     present (true) only when Spotify has lyrics; without it the Lyrics button is disabled.
   - `spclient.wg.spotify.com/color-lyrics/v2/track/{id}`: the lines, with start times.
     Spotify also fetches the *next* song's lyrics ahead of time.

   For a song without lyrics, the page script adds `has_lyrics: true` to the metadata.
   Spotify then asks for its lyrics, gets a 404, and the page script answers instead with
   lyrics we found elsewhere, in Spotify's own format. Spotify renders them like its own,
   spinner and errors included. (Verified live, 2026-11-09.)

2. **How it's drawn: attributes and CSS.** Each line is a `[data-testid="lyrics-line"]`
   element wrapping one text element; both belong to React. We never add or remove nodes.
   A decorated line becomes a column of three slots: Spotify's own text, our `::before`
   and our `::after`. The attributes `data-sk-a` (the romanization, or the original script
   on a restored song), `data-sk-b` (the translation) and `data-sk-big` (which slot is the
   main line: a, b, or c for Spotify's own text) tell the stylesheet what to draw and how;
   `data-sk-hide`, `data-sk-alias`, `data-sk-dir` and `data-sk-compact` (Spotify's small
   lyrics card, the mini player, narrow views) refine it. Spotify's classes for past /
   current / coming lines set colour and opacity on the line element, so our text inherits
   them.

   Decoration is **keyed by the line's text** within a song: a line reading X shows the
   romanization of X. A lyrics list on screen belongs to the known song that has at least
   half of its lines, so any song's panel, mounted or sliding out, is decorated from its own
   song and never another's. When our lines change height (a mode switch, a translation
   arriving), the content script scrolls by however far the highlighted line moved, so
   Spotify keeps following the song.

## Native script

When Spotify serves a song's lyrics romanized (Latin lines, but the track's
`language_of_performance` is Hindi, Tamil, ...), the page script asks for a copy in the
song's own script: YouTube Music and LRCLIB at the same time, YouTube Music's copy tried
first. Not when most of Spotify's lines are already in that script: the lines that look
romanized are then hooks or ad-libs ("ddu-du ddu-du"), not a romanized song. A copy must
prove it is the same song: romanized by us, it has to read like Spotify's lines
(consonant-skeleton similarity), line by line, or, when the two break their lines
differently (one joins what the other splits, a chorus written once), as a whole text: most
of Spotify's text in the copy, most of the copy's in Spotify's, most of Spotify's lines each
inside one or two of the copy's, and, both timed, enough of them starting on time (a copy
timed to another recording would play out of sync). A song remembered as having no copy is
looked up again once when the judging changes (`JUDGE_VERSION`). The copy is shown as it is,
with its own lines and timings. Same number of lines ("aligned"): it can also go over
Spotify's lines, on Spotify's timings, when it arrives after Spotify drew them.

The page script holds Spotify's response for up to 2.5 s for the song playing (until the
copy arrives; the lookup is three requests to YouTube Music in a row and takes 0.9 to 2 s),
and up to 12 s for a song Spotify fetches ahead of time (nobody is reading it yet; once it
starts playing, at most 2.5 s more). An aligned copy that arrives after Spotify has drawn its romanized lines
still reaches the screen: the content script maps each romanized line to its
original-script line. A copy with its own line breaks waits for the song's next load.

## Parts

```
page (MAIN world, document_start)        content (isolated world)            background (service worker)
 fetch hook                               bridge: page RPC <-> runtime         lyrics: LRCLIB, YouTube Music,
  metadata/4  -> report, add has_lyrics   line map: text -> processed            Unison, matching, cache
  color-lyrics 200 -> report lines        decorator: data-sk-* on lines        text: script detection,
  color-lyrics 404 -> ask, answer         mode pill (shadow DOM)                 romanizers, translation, cache
 media elements -> clock                  word sweep, lit line (by clock)      word timing: Unison, aligned
                                          settings (storage.sync)
```

- `src/page/`: runs in Spotify's own JavaScript world, so it sees Spotify's `fetch`.
  It cannot call extension APIs; it talks to the content script with `window.postMessage`.
- `src/content/`: owns what the user sees. Every set of lyrics that passes through the
  network (current song, prefetched next song, ours) is processed as soon as it arrives,
  so song changes are instant. Lines on screen that we have never seen are collected
  from the DOM and processed as a group (the fallback, never the main path).
- `src/background/`: everything slow or heavy: network lookups, the Japanese
  dictionary, translation, caches in `storage.local`. Also the toolbar button
  (`toolbar.ts`): the manifest declares no popup, a click away from Spotify goes to the
  Spotify tab (or opens one) and opens the popup there (`action.openPopup`), and a Spotify
  tab is given the popup as a setting of that tab alone, each time it sends the background
  a request. No "tabs" permission, no listener on other tabs. The popup asks a tab that is
  still loading again until its page answers ("Opening Spotify…").
- AI translations: which languages the translation server translates into is the server's
  setting (`TARGETS` in `server/wrangler.jsonc`), never a list in the extension. The
  extension asks for the listener's language; a server that doesn't serve it answers 422
  once, remembered per language for a day (`src/background/text/ai.ts`). An AI line that only
  respells its line in the other script is not taken (`respelled.ts`): Google's shows.
- Romanized lines drawn while their original script is still being looked for are held, not
  translated (`LineStore.addSong`'s `original`): the search's answer decides whether they
  are replaced (the lines in their own script are translated) or translated as they are.
- Waiting: `LineStore.status` is the one place that says where a song stands (on its way,
  can't be had, nothing to say); the lines (`data-sk-wait`, drawn by `decorate.ts`), the
  switcher's pulse and the caption all read it.
- Word by word (`src/content/sweep.ts`, `litLine.ts`): the line being sung fills in, every
  part of it shown, by a CSS animation per line (a mask per part, one number animated) at the
  pace of its words' times. The times are Unison's: lyrics found there carry them, and for any
  other lyrics (Spotify's own included) the background asks Unison for the same recording and
  lays its timed letters onto the lines shown (`src/background/lyrics/timing.ts`,
  `src/shared/wordAlign.ts`: an alignment over the whole song that favours runs and word
  starts; a line takes times only when most of its letters line up in runs, a song only when
  half its lines do). It all runs by the song's own clock: the page hook watches every media
  element from when it is made and sends the playing one's time (Firefox steps it by ~40 ms;
  the freshest recent reading is used). Spotify's own highlight runs up to a second off the
  audio, so while lines are swept the clock decides which line is lit too, every line given
  the look Spotify gives its state, read from an unseen copy of a line with Spotify's class for
  it. Spotify replaces the two lines it changes at every highlight move: the view decorates
  added lines inside its MutationObserver callback, before they are painted. No clock (the
  song on another device, or not played since the page loaded): no sweep.
- `src/shared/`: types, the message protocol (one typed table), settings.
- `server/`: the translation server, a Cloudflare Worker and one Durable Object (its own
  package). As a song's lyrics load, the background (`src/background/text/ai.ts` aiLookup)
  asks whether the server already has it, by a fingerprint of its lines
  (`src/shared/fingerprint.ts`; never the lines, and a lookup never starts a translation).
  A song it has, completely, gets no translation from Google at all (`LineStore.ensure`,
  which waits at most 0.5 s for the answer); Korean and Japanese songs still do, because
  `src/shared/align.ts` puts back lines the AI swapped by comparing with Google's. A song the
  server doesn't have is sent, lines and all, only once it is in a lyrics view (never one
  Spotify fetched ahead): the answer replaces Google's line by line (`LineStore.ensureAi`). A song the server hasn't translated yet is queued in its backlog: Google's stays,
  and the song is asked about again when it next plays (at most every 10 minutes). The server
  answers the extension through CORS, so the extension needs no host permission for it. See
  `server/README.md`.

## Rules

- One identity for a song: Spotify's base62 track id. One identity for a line: its text.
- No timers that guess at timing. No polling loops.
- No node that React owns is ever created, moved or removed by us.
  Our one node in Spotify's tree is the switcher's host, appended to the element holding
  the lyrics view: zero-size and absolutely placed, so it takes no part in the view's layout.
  Spotify opens and closes that view with a view transition that draws it as one layer above
  the page; on body, the switcher showed only once the animation ended (2026-11-10).
- If something we depend on is missing, do nothing and report it; never break Spotify.
- YouTube Music and Google Translate's main endpoint are the exceptions to plain requests.
  YouTube Music serves timed lyrics only to its Android app, and refuses an extension's
  Origin; Google Translate is asked as its Android app (`client=at`, the app's User-Agent;
  the owner's decision, 2026-11-10). Both are made as that client, with header rules limited
  to this extension's own background requests (`tabIds: [none]`, `initiatorDomains: [this
  extension]`). YouTube Music kept by the owner's decision (2026-11-09). No
  captchas or sign-ins are worked around anywhere.
- No request the extension makes carries cookies: each asks for none (`credentials: 'omit'`)
  and the header rules take the Cookie header off as well. Chrome sends a site's cookies to
  hosts in `host_permissions` unless told not to: the listener's YouTube sign-in went out with
  the requests made as YouTube Music's Android app until 2026-11-14 (seen in the test profile).
- A copy of a song's lyrics from elsewhere is found by title, artist and length
  (`lyrics/match.ts`: artists compared as whole names, never as letters inside another name;
  titles by their names, so one that only starts with another is another song),
  and checked against Spotify's own words wherever Spotify has any: line by line for a copy in
  the song's own script (`lyrics/native.ts`), as a whole text for a synced copy of unsynced
  lyrics (`shared/sameLyrics.ts`). Only a song Spotify has nothing for rests on the match alone.
  Among copies, one in the song's own script comes before a romanized one, synced before
  unsynced first (`lyrics/find.ts`).
