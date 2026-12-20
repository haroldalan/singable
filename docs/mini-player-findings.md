# Mini player: what the browsers allow (experiments, December 2026)

What a floating mini player of ours can and cannot do, measured live before any design work.
All of it was run with the dev kit's `__skDev.pipLab(...)` (src/devkit/pipLab.ts) and the live
harness (tools/live), in Chrome 159 and Firefox 162, on a free account. Nothing here was asked of
the owner.

## Why there is room for one

- When this was measured (2026-12-20) Spotify's web player had no mini player for anyone: its
  script (shared with the desktop app) carried a complete one behind the flag
  `enablePiPMiniPlayer`, then off by default. **The next day it was on** (2026-12-21; see "Spotify's
  own Miniplayer, live" below).
- The flag names say what Spotify thinks a mini player needs: auto-open, position restore, drag to
  move, controls that hide, a queue, settings, video, skins, a Jam QR code.
- Our `main.ts` already decorates "Spotify's mini player" (any picture-in-picture window the page
  opens). That code waits for a window the web player never opens; when ours exists it must not
  decorate ours a second time.

## The window itself (Document Picture-in-Picture)

| Question | Chrome 159 | Firefox 162 |
|---|---|---|
| The content script can open it | yes | yes |
| What opens it | a real click or a key press on Spotify's page; a script alone is refused ("requires user activation") | the same |
| A keyboard shortcut on the page (Alt+Shift+M tested) | yes | yes |
| Size asked for is used | yes on first open; afterwards Chrome reopens it at the size it last had for the site | yes (340×200 asked, 340×200 got) |
| Resize from our code | only from a click inside the window (resizeTo needs user activation in it) | the same (without a click nothing changes) |
| Survives Spotify's page moving between views | yes | yes |
| Opens by itself on a tab switch (Media Session "enterpictureinpicture") | registered without error, but never fired under test control in 6 setups (see below) | n/a (Chrome-only feature) |

**Opening by itself.** Chrome documents the conditions: audible in the last 2 s, audio focus, Safe
Browsing pass, top frame, no other picture-in-picture window, and either a high media-engagement
score or the site explicitly allowed; the first time, Chrome asks inside the window ("every time,
only this time, never"). It never fired here, with the feature flags forced on, the site allowed,
an audible tab, a real tab-strip switch, and no automation flags. It may still work for real
listeners, but it cannot be checked here, so the design must not depend on it: at most an extra.

## Hidden tab: does it keep working?

The question that decides whether the mini player is worth building: when Spotify's tab is behind
another tab, does the window stay smooth and the clock keep coming?

**Firefox:** while our window is open, Firefox counts Spotify's page as visible even with another
tab in front (without the window it is hidden), so nothing is slowed: 60 frames a second in the
window and in the page, timers at full rate, the clock at ~8 messages a second.

**Chrome**, measured with everyday background slowing (the harness used to turn it off, see below):

| Spotify's tab | window frames | content-script timers | audio clock messages |
|---|---|---|---|
| in front | 60/s | 10/s (of 10) | ~4/s |
| hidden 12 s | 60/s | 10/s | ~4/s |
| hidden 1 min | 60/s | 10/s | ~8/s |
| hidden 6 min (after Chrome's 5-minute heavy slowing would start) | 60/s | 10/s | ~8/s |

With the window open, Chrome does not slow Spotify's page at all. Without it, the page draws 0
frames while hidden.

**Starting playback while hidden.** A Spotify tab that is hidden and paused does not really start
when told to play from elsewhere (another Spotify tab, a script): it says "playing", stays silent
and its position does not move until the tab is shown. With our window open, a click on a play
button in the window started it at once (audible, position moving) with the tab still hidden,
in Chrome and in Firefox.
The window is what keeps the hidden tab fully alive.

## Controls (Spotify's tab hidden)

Pressing Spotify's own buttons from the content script, as buttons in the window would:

- Play / pause, next: work.
- Seek: setting Spotify's progress slider (`[data-testid=playback-progressbar] input`, value in ms,
  then `input` and `change` events) moved the song to the asked place.
- Like: one click on "Add to Liked Songs" saves the song. Unliking is harder: once saved the
  button becomes "Add to playlist" and opens Spotify's playlist menu; it takes unticking Liked
  Songs there and pressing Done. Done from code here (and undone on the test account); doable but
  the most fragile of the controls.

## Spotify's look in the window

Copying Spotify's 22 stylesheet links and 6 inline styles into the window, plus the root element's
classes (`encore-dark-theme ...`), gives the window Spotify's font (SpotifyMixUI, its Cyrillic
version loaded too) and its colour variables (`--background-base` #121212, `--text-base`,
`--essential-bright-accent` #1ed760, `--text-subdued`...). The window can look exactly like Spotify
without shipping fonts of our own.

## Two Spotify tabs (Connect)

A second Spotify tab in the same browser becomes a remote: its bar says "Playing on Web Player
(Chrome)", it gets no audio clock (0 messages), but its position text follows the playing tab.
The mini player should live in the tab that plays; in a remote tab it would need its clock from
Spotify's progress bar (seconds, not milliseconds).

## Ads

Not seen in this round: 15 minutes and six songs of play brought none (Spotify spaces them
unevenly). The earlier feasibility run saw them, with the page reporting the playing item as
unknown. The design needs an ad state: show what Spotify shows (the ad's title and picture, its
controls as Spotify allows them), no lyrics, nothing skipped or hidden.

## A Firefox quirk

While the window is open, a link that Spotify's page opens in a new tab opens in a new Firefox
window instead (seen with `target=_blank`; without our window it opens a tab). Rare on Spotify's
page, but users would notice; worth watching for when built.

## What this means for the design

- **Opening:** a button of ours on Spotify's page (in the player bar, beside Spotify's own
  buttons, where the desktop app puts its mini player button) and a keyboard shortcut. Both count as
  the click the browsers require. Opening by itself on a tab switch can't be counted on.
- **It keeps the tab alive:** while it is open, Spotify's hidden tab runs at full speed and starts
  playing from our buttons. Without it, a hidden paused tab won't start. That is a reason to use
  it, and it must never break: the window should hold everything a listener needs while away
  (play, next, previous, seek, like), not just lyrics.
- **Size:** responsive from very small to large. Chrome reopens it at the size the listener last
  gave it, so their choice sticks without settings. Our own size changes need a click in the window
  (a "bigger / smaller" button works; changing size by itself does not).
- **Look:** Spotify's own fonts and colours, borrowed from the page at open time, so it matches
  Spotify whatever Spotify changes.
- **Ads, remote playback and songs without lyrics** each need a state of their own (see above).
- **Firefox:** the same window works; Chrome first, Firefox in the same build.

## What the harness gained

- `__skDev.tabAway()` / `tabBack()`: a real tab switch through the extension's tabs API, in Chrome
  and Firefox (the Firefox driver's own tab switch hangs).
- Firefox driver: links open tabs (not windows), as in everyday Firefox.
- `evalQuiet`: eval without the user gesture Puppeteer adds (it made "needs a click" invisible).
- No `--window-size` flag: Chrome applied it to picture-in-picture windows too (340×200 came out
  at 80% of the screen). The test window is sized after launch instead.
- Everyday background slowing on by default (Puppeteer turns it off); `SK_UNTHROTTLED=1` for the
  old way.
- `SK_MUTE=tab`: tabs muted instead of the whole browser, so Chrome still counts Spotify as audible.
- `SK_FEATURES=...`: Chrome features to switch on.
- `evalIn` (another tab, with an index for tabs of the same address), `pipEval`, `pipShot`,
  `pipClick` (a real click inside the floating window).

## First build (2026-12-20, branch mini-player)

Built to the design canvas and the owner's answers: the window shows the view chosen on the big
screen (no switcher of its own), controls are always on screen, it never opens by itself, and
it only likes (unliking stays in Spotify). Code in `src/content/mini/`.

- Opens from a button beside Spotify's full screen button, or Alt+Shift+M; the same closes it.
- Three sizes by the window's own size: strip (under 210 px tall), large (470 px tall and 420
  wide or more), compact between. Compact drops the lines either side of the sung one before
  anything is cut, then makes the sung line's letters smaller (never under 14 px).
- Lines are each line as the lyrics view draws it (`partsOf` reads decorate.ts's decoration), so
  modes, two lines and all three lines carry over. Word by word fills the line letter by letter
  at the words' pace, every part at once.
- Like uses Spotify's own icons (plus, then a green tick), as its player bar does.
- Spotify loads the current and next song's lyrics with its sidebar and lyrics view closed (its
  Now Playing card stays in the page, out of sight). Not so with its Queue or Connect panel open
  in the card's place (found 2026-12-21): it loads none, and the window was blank, with no word,
  from the second song on. The page hook now asks for them as Spotify last did (its own request,
  sign-in and all, in its own page, with the song changed), once a song, when the window is
  open and the song has none 1.5 s in; before Spotify has asked for any lyrics since the page
  loaded, the address is built on the server it asks for song details, with that request's
  sign-in. The answer goes the usual way, so it is romanized and translated as ever.

Found on the way: Spotify's Canvas (the looping video behind the Now Playing view) is a media
element the page hook took for the song, and the song's clock jumped back to 0 every 7 seconds
while one played. That broke the word sweep in the lyrics view too. The hook now ignores looping
elements and ones in the page (`isSongMedia`).

Checked live in Chrome and Firefox on the real window on screen (driver `pipScreen`): every size,
play, pause, next, seek, like, the fill, and Spotify's tab hidden.

## Every state checked (2026-12-20, second pass)

- **An ad** (came after 85 skips on the free test account, twice): Spotify's bar has no song link
  then (`ad-link`, `context-item-info-ad-subtitle`); the window showed "Nothing playing" until the
  bar reader learnt it. Now the ad's name and "Advertisement • 1 of 2", previous and next greyed as
  Spotify greys them.
- **No lyrics**: an instrumental is titled so; Search again shows Searching…, then Still no lyrics
  or Lyrics found (whose reload also closes the window: the window says so). After this song was
  followed through to the song's end. Lyrics from our sources alone show as Spotify's do.
- **Unsynced lyrics** scroll in every size (they could not in compact or the strip).
- **Another device**: Spotify moves its slider only every 5 s there but draws its bar smoothly
  (`--progress-bar-transform`), and its green "Playing on …" bar has the design system's
  `encore-bright-accent-set`; reading those stopped "Playing on another device" and the play button
  flickering. The line lights whole there (the place is a second late); play and pause show at once.
- **Nothing playing**: no time row, play shows play.
- **Room**: letters grow with the window; compact shows as many lines around the sung one as fit
  and the next one whole on up to two lines; large keeps its first and last line reachable from the
  lines' own height (from the width it overflowed the controls).
- **Legibility**, 20 songs' colours: the lowest contrast was 6.9:1 (lines already sung), the sung
  line 12.2:1 or more. Times and artists 12 px as in Spotify's bar; buttons 36–40 px (Spotify's 32).
- Modes, all three lines, word by word on and off, close and reopen (button, Alt+Shift+M, the
  window's own close), Alt+Shift+M left alone in Spotify's search box.

Harness notes: a locked screen makes every page hidden (calls stall, the window will not open);
`SK_PORT` runs a second driver; `cpu` reads Chrome's script time; `pipWheel` scrolls the window.

Harness: `pipSize` sizes the real window (never emulated: an emulated page bigger than its window
showed cut off, the owner saw it), `pipScreen` captures the window's pixels on screen; Chrome runs
without its automation bar (it took 90 px inside the mini player); Firefox grants the add-on its
site access at install.

## Third pass: use cases, and what other floating lyrics windows do (2026-12-20)

What others do (research: Spotify's desktop mini player, Apple Music's, Flying Lyrics, Navi
Lyrics, SLyrics, Lyricify, LyricsX, Musixmatch, Better Lyrics, NetEase-style desktop lyrics):
Spotify's own mini player shows no lyrics, and its users keep asking for them. Nobody handles
ads. Every rival that floats lyrics hides its controls until hover; ours stay. Adopted: a click on
a line jumps there (Navi, LyricsX), and lyrics without timing say so (Navi, Flying Lyrics). Not
adopted: blurred cover backgrounds, glows, skins and font pickers, dimming by distance (it would
lower the contrast measured above), lock and click-through (a picture-in-picture window can't).

- **Found lyrics** (Search again) show in the window about two seconds after they're found, with
  no reload; Spotify's page still shows them after its own reload, as before.
- **A click on a line** goes there. Spotify's slider steps by 5 s, so the step is lifted while the
  place is set (it landed up to 2.5 s off); the window shows the new place at once (the song's
  clock follows about 0.6 s later). Works playing here and on another device, Chrome and Firefox.
- **Podcasts and audiobooks**: the show's name under the title (the bar's widget is "-v2" for
  them), times past an hour as 2:06:12, Spotify's 15 seconds back and forward in place of
  previous and next (as its phone app has them), Spotify's own words on its save button, and a
  long title capped at four lines.
- **"Playing on another device"** only when Spotify's green bar says so: a podcast playing here
  has no clock of ours, and its moving place had been taken for another device.
- **Unsynced lyrics** say so above them, and their lines take no clicks.
- Chrome keeps the window's size and place across closing and Spotify reloads: nothing to store.
- A song picked cold leaves the lines area empty for about 0.4 s; queued songs' lines arrive with
  their title.

## Fourth pass: lines that move as Spotify's do, and every window shape (2026-12-20)

The owner, from their own 292×421 window: the lines didn't animate as in Spotify's lyrics panel,
and the layout used the window badly (six lines in a band, wide empty strips above and below).

Spotify's lyrics panel, measured live (computed styles, and its scroller read every frame):
- every line the same size and weight (48 px, 700); the sung line is told by its colour alone;
- colour changes take 0.1 s, ease-out; lines sung are dimmed (opacity 0.5);
- the column glides to the next line in about 0.3 s on an ease curve, whatever the distance.

What changed:
- Compact and large both scroll a column of every line, as Spotify's panel does, with the sung
  line a third of the way down. No more swapping a handful of lines with a bigger sung one.
- The glide is our own (0.3 s, CSS `ease`): Chrome's smooth scroll covered a mini-sized step in
  0.1 s, which read as a jump. The listener's wheel stops it and following waits 5 s.
- Room above the first line and below the last is spacers, not padding: padding can't shrink,
  and held the lines' area taller than its row in short windows (lines drawn over the controls).
- Lines run soft into the area's top and bottom edges (a short mask) instead of being cut
  through their letters.
- The lines to come are the song's colour moved a quarter toward the ground: at one size, white
  against #c7ced6 (a grey song) was too close to tell the sung line.
- Wide and short windows (at least 560 px and twice as wide as tall) put the song and controls
  on the left and the lines down the right, with bigger letters. Episodes and ads keep the stack.
- Compact under 260 px tall leaves out the song row, so 300×220 shows three lines, not one and
  a half.
- The strip's next line rises into place (0.3 s). Reduced motion turns every movement off.

Checked live in Chrome: 300×220, 380×300, 292×421, 520×600, 560×160, 600×240, 720×280,
1000×320; an English song, a Korean song with two lines beneath, an episode; glide timings read
per frame (0.3 s, matching Spotify's); wheel scroll held, then following resumed with the sung
line at 35%. Not checked in Firefox this pass.

## Spotify's own Miniplayer, live (2026-12-21)

Spotify switched `enablePiPMiniPlayer` on by default. Seen in the owner's own Chrome and Firefox
(Spotify picks a disabled stand-in when `navigator.webdriver` is true, so tools/live never shows it;
it is not to be hidden from Spotify):

- **Chrome and Edge**: a Document Picture-in-Picture window, "Spotify MiniPlayer". The cover fills
  it, one row of title and like below; mute, shuffle, previous, play, next, repeat, share and the
  seek bar show only under the pointer. Under 300 px either way a free account sees only "You
  discovered a Premium feature" over the whole window; "Not now" grows it to 300×300. It plays a
  video podcast or music video inside it (425×300). No lyrics.
- **Firefox**: the browser's video pop-out of the cover (a canvas drawn into a muted video), only
  while the music plays in that Firefox, not for a video or an ad. No title, no Spotify controls.
- Its entry points: the bar button (`data-testid="pip-toggle-button"`), "Open in Miniplayer" over a
  video in the Now Playing view, the onboarding card "Try the Miniplayer", the `/launch-miniplayer`
  route, and Chrome's Media Session "enterpictureinpicture" (open on leaving the tab).

What ours does about it (src/content/mini/button.ts):

- Our button takes the place of Spotify's (its button is hidden while ours is there); a click on any
  button with Spotify's Miniplayer sign opens ours, unless a video plays.
- With a video (a `<video>` that does not loop: a Canvas always loops), the button presses
  Spotify's hidden button in our place, as only its window can show the video. Spotify moves the
  video into its window, so a video there counts too. With its video window open, the button
  closes it.
- Spotify's window open without a video (it ended, or Spotify opened it by itself): the button
  replaces it with ours. Closed first, then ours 150 ms later (the click still counts): opened
  straight over it, Spotify's page took ours for its own and kept its next video "Playing in
  Miniplayer", out of the page, until "Bring back to main window".
- Spotify's page sets up whichever such window is open when its own closes: title, classes, its
  scripts and a stylesheet, all scoped to its own markup. Ours keeps its title; nothing else
  shows.
- Chrome's "Claude started debugging this browser" bar takes about 60 px of any such window while
  Claude in Chrome is attached: a 300 px tall window is 244 then, and Spotify's shows its Premium
  prompt. Not seen by listeners.
- Checked in the owner's Chrome with tools/live/probe (the real button and window code with
  made-up lines, given to the page through a file input), and in the test browsers with the full
  build.

## Spotify's lyrics view, read and measured (2026-12-21)

From its code (web-player.c46c3d13.js, module 43820, and web-player.38ead97a.css) and a frame by
frame recording in Chrome 159 (NewJeans "Super Shy", line synced, view 594 px tall):

- **No animation of its own.** The current line calls the browser's
  `scrollIntoView({ behavior: 'smooth', block: 'center' })`: the sung line goes to the middle of
  the view, never above the top (the scroll can't go below 0).
- **A follow zone.** It scrolls only if the new line's top is inside a band centred in the view:
  80% of the height for a view 400 px tall or less, 50% from 600 px, in between linearly. A line
  outside it (the listener scrolled away) is not followed, and a "Sync" button shows until pressed;
  Sync glides back (1,650 px in about 0.9 s) and following resumes.
- **Instant instead of smooth** when the line jumps more than 4 lines (a seek), the tab is hidden,
  or motion is reduced. A wheel or touch scroll in progress holds it off until `scrollend`.
- **The glide is the browser's**: its duration grows with the distance (68 px 183 ms, 98 px 218,
  116 px 250, 166 px 281 to 300, 204 px 334), on a curve close to CSS `ease` (half the time, 80%
  of the way). It starts on the frame the line changes.
- **Late lines.** It reads the song's place every 500 ms: lines lit 50 to 506 ms after their start
  (8 lines: +160, +68, +440, +269, +373, +50, +506, +160 ms; about 250 on average). Ours lights on
  the audio clock, on time.
- **Room above.** Two blank lines before the first; the lyrics page has a 64 px top margin, and in
  the Now Playing view (where the Lyrics button opens it today) 25% of the screen's height on top:
  the first line started 251 px down the 594 px view (42%).
- **Colours.** The song's own (its higher-contrast set when there is one): to come and sung in the
  "inactive" colour, sung at half opacity, the current one "active" (white). Sung and coming lines
  change colour and opacity over 0.1 s ease-out; the current one has no transition. Lines 0.6 em
  apart (1.4 em before a gap); a translation beneath at 0.6 em, 70% opacity, regular weight.
- **Lines only.** The web player draws whole lines; no word by word (its data knows
  SYLLABLE_SYNCED, the web view doesn't use it).
- **A click on a line** seeks there, glides it to the centre, and resumes playback if paused.
- The Now Playing sidebar's card ("card" format) always follows, with no zone and no Sync button.

### What the mini window took from it (2026-12-21)

The lines start at the top and the sung line walks down to the middle before they move (Spotify's
page pads a quarter of the screen above, a third of a small window); the sung line then stays in
the middle; the glide is `scrollTo({ behavior: 'smooth' })`, so each browser moves as Spotify's
view does there (Chrome about 150 to 200 ms a line, Firefox about 600). Kept from before: lines
lit on the audio clock (Spotify's are up to half a second late), following again 5 s after the
listener's own scroll, and a jump for a move longer than the
area.

### How Spotify's lyrics view ends (measured 2026-12-21, Chrome, Super Shy, Now Playing view)

- **No room below the last line.** Under it there is only the "provided by" credit (20 px padding,
  20 px margin) and the hidden control row; nothing lets the last line rise to the middle. The
  scroll reaches its bottom about three lines from the end, and the last lines light lower and
  lower, the start in reverse: 66%, 66%, 74%, then the song's final line (a blank one, 2:31.97
  of 2:34) at 88% of the view, with the credit at 93%.
- **Next song: a jump.** When the next song starts, the view jumps to its top in one frame (no
  glide). For about 0.8 s both songs' lines are drawn together, then only the new one's; its
  first line lit straight away.
- **Each glide settles the same in both.** The same browser call: Spotify 68 px in 183 ms, ours
  72 px in 181 ms; both at about 80% of the way after 83 ms, then a long soft tail (the last 8%
  takes about 80 ms).
- Aside: the Now Playing view grows when Spotify hides its controls (594 to 730 px); the lit
  line shifts with it (50% to 41%) without a scroll.

Ours, the same end in a 380x300 window (after 8b9e49a): the last line rises to the middle, with
half the area empty below it; when the song ends, the old song's lines jump to their top with
nothing lit for about 0.5 s before the next song's lines replace them (the place resets to 0:00
before the song's name changes).

Changed after this (2026-12-21): no room below the last line, so the last lines walk down as
Spotify's do; the lines stay put through a song's end until the next song's arrive (one jump,
as Spotify's). Spotify's bar shows the next song's length a frame before its place goes to 0:00,
so a song's end is judged by the length shown before. Also: O / R / T in the window; the wide
layout's cover fills its left column (as the Now Playing panel); the strip shows the next line.

Later (2026-12-21): the window has Spotify's Sync button too, at its own size, shown while the
listener has scrolled the sung line out of view; the 5 s return stays, now without waiting for the
next line.
