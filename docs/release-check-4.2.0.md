# Release check for 4.2.0 (mini player, NetEase, Unison fix)

What 4.2.0 adds over 4.1.1 (`git log main..mini-player`): the floating mini player, NetEase as
the last lyrics source (through our server, deployed 2026-12-20 as dd6df445), the Unison
link-only fix. Everything below was run in the test harness (tools/live), real songs, the free
test account. Result column: ✅ passed, ❌ failed (then fixed, see notes), ➖ not possible here.

## A. Builds and static checks
| # | Case | Result |
|---|------|--------|
| A1 | Type check, all unit tests | ✅ tsc clean; 41 files, 631 tests; server tsc clean, 118 tests |
| A2 | Release builds for Chrome, Firefox, Edge: no dev kit code inside | ✅ chrome, firefox, edge: no `__skDev` in any file |
| A3 | Mozilla's checker on the Firefox build (0 errors, the known warning only) | ✅ 0 errors, 1 warning (the known `Function` in the Japanese analyzer) |
| A4 | Manifests: no new permission, host or data-collection change against 4.1.1 | ✅ identical to 4.1.1 key for key |
| A5 | Locales: every new message in en, es, id, pt_BR | ✅ 109 keys, the same in all four; every `mini*` key present |

## B. Mini player, Chrome (release build unless the case needs the dev kit)
| # | Case | Result |
|---|------|--------|
| B1 | Button beside full screen; label and shortcut in its tooltip; green while open | ✅ beside `fullscreen-mode-button`; "Close mini player (⌥⇧M)"; green while open |
| B2 | Opens by the button and by Alt+Shift+M; closes by both, by its own ✕, and Alt+Shift+M inside it | ✅ button, page shortcut, the window closing itself, Alt+Shift+M inside the window |
| B3 | Opened mid-song: lines already at the sung line, no glide from the top | ✅ opened 20 s in: lines placed in the first frame, sung line at 35%, no movement |
| B4 | Synced song: sung line white, glide 0.3 s per line, colours 0.1 s | ✅ glide 0.3 s on `ease`; colours `color 0.1s ease-out`; a move longer than the area jumps (seek, restart) |
| B5 | Word by word sweep on a song with word times; paused holds | ✅ LEMONADE: the lit part grows 17→65 of 67 letters in 2 s; paused, it holds (40 then 40) |
| B6 | Korean song, romanized + Hangul beneath; mode changed on the big screen follows in the window | ✅ one Korean line through original (Hangul), translated, romanized, all three, one line |
| B7 | Unsynced lyrics: note above, free scroll, lines take no clicks | ✅ Iga Nana 今だけ: note, no sung line, wheel scrolls, lines not clickable |
| B8 | No lyrics → notice; Search again finds them; window shows them without reload | ✅ WENDY after seedNone: Searching… then 57 lines within 2 s, no reload |
| B9 | Instrumental | ✅ Yann Tiersen: "Instrumental", its caption, Search again |
| B10 | Podcast episode: title, show, ±15 s, time over an hour | ✅ Huberman episode: 1:02:06, ±15 s land at once, Spotify's labels |
| B11 | Ad (free account): what Spotify's bar says, controls as Spotify allows | ✅ an ad after 15 skips: "Spotify", "Advertisement • 1 of 2", 0:30; previous, next and seek greyed as on Spotify's bar; no lyrics area, no song row. The song after it is fine wide and as a strip |
| B12 | Nothing playing (fresh page) | ➖ not reachable on demand (Spotify restores the last song on load); seen in the second pass: "Nothing playing" and how to pick a song |
| B13 | Another device (Firefox playing, Chrome remote): label, play/pause, line click | ✅ Firefox playing, Chrome the remote with Spotify's tab hidden: "elsewhere" label; window within 1 s of Firefox for 4.5 min, across a song change (LEMONADE → TT) |
| B14 | Controls: play/pause, previous, next, seek drag, like (then undone), Space | ✅ previous: once to the start, twice to the song before (as Spotify); Space plays and pauses inside the window; like reaches Spotify's bar, then undone through Spotify's menu and the window's heart followed back |
| B15 | Line click forward and back: lands on the line, lights at once | ✅ forward and back; far ones jump, near ones glide |
| B16 | Wheel scroll holds 5 s, then follows again | ✅ wheel holds, following resumes with the next line |
| B17 | Song changes: next in queue, pick from search, end of song to next, repeat one | ✅ next (lines with the title), song end to next, seek to 0 (as a repeat; repeat itself is refused on the free account) |
| B18 | Sizes: strip, compact tall, compact short, wide, large; resize while playing | ✅ strip, compact tall and short, wide, large, in Chrome and Firefox; resizing while playing keeps the sung line at 35% |
| B19 | Tab hidden (another tab in front) for minutes: lines keep time | ✅ 7 min behind example.com, three songs: window clock 30 s per 30 s, lines in step |
| B20 | Navigation inside Spotify (search, album, lyrics view) keeps the window | ✅ search, Liked Songs, a track page, home: window stays (a track page starts its song on this account, with no extension too: Spotify's) |
| B21 | Spotify tab reloaded or closed: window closes, button state resets | ✅ page reload closes the window; one button, not pressed |
| B22 | Extension updated/reloaded with the window open: no errors left on the page | ✅ chrome.runtime.reload() with the window open: it keeps working until the page reloads; no errors |
| B23 | Reduced motion: no glide, no rise, colours change at once | ✅ jump instead of glide, transitions 0 s, no rise in the strip |
| B24 | Arabic or Hebrew song: lines read right to left | ✅ Amr Diab "Tamally Maak": original mode all parts right-aligned, romanized mode left (fixed: parts beneath used to align by their own script) |
| B25 | All three lines on: three parts per line, still readable in compact | ✅ three parts per line at 292×421, readable |
| B26 | Script cost with the window open (cpu) | ✅ 17 ms of script a second in the page (hidden, window open), 0 in the window |
| B27 | Interface languages es, id, pt_BR: window text fits | ✅ Spanish at 300×220, 560×160 and 300×260: no lyrics, its two buttons, unsynced note, all fit. Spanish is the longest or within a few letters of the longest for every message the window shows, so id and pt_BR fit too |

## C. Main extension, regressions (release build)
| # | Case | Result |
|---|------|--------|
| C1 | sweep-release-check.mjs on its songs | ✅ 6/6 on the release build (sweep p90 7 ms from the audio, pause holds) |
| C2 | A song only NetEase has: found, synced, credit lines stripped | ✅ JELEE 重力級拘束ラブ (only NetEase has it): 48 lines, synced, no credit lines; in the window too, in Chrome and Firefox |
| C3 | Popup opens, settings change, star card, Discord link | ✅ draws as before; Original/Romanized chosen in the popup reaches the window at once |
| C4 | Users who never open the mini player: no button where Document PiP is missing | ✅ by the code: the button is placed only where `documentPictureInPicture` exists, and toggle and the shortcut return without it |

## D. Firefox
| # | Case | Result |
|---|------|--------|
| D1 | Release build: lyrics view, romanization, popup | ✅ release build: no dev kit; romanized lines with the Japanese beneath, synced, lit line white at 35% |
| D2 | Mini player: opens, synced glide, strip, wide, podcast, line click | ✅ opens at 380×300; glide 0.3 s and sweep as in Chrome; wide, strip, large; line click; Firefox keeps the size between openings (430×360 after reopening) |
| D3 | Remote of Chrome (B13 from the other side) | ➖ Firefox was the playing side in B13, not the remote; its window runs the same code, and as the remote it was not opened |

## Found and fixed in this round
- A move longer than the lyrics area (a seek, a song's lines restarting) glided 4,700 px: it now jumps.
- Arabic: the lines beneath a right-to-left line took their own script's direction; each line now carries one.
- Review: the lines were redrawn whenever any song's translation arrived (the key held the store's version); a redraw nested inside placing the sung line; a double open left a timer running; the tick ran on the Spotify tab's timer; a drag wasn't reset on close; a NetEase failure marked a search incomplete; the server cached a half-failed NetEase answer as "none" (the server fix needs a deploy).

## Looked like bugs, weren't
- First click on the button "doing nothing": Spotify's full page Now Playing view was open over the bar (its hidden control row takes the click). Alt+Shift+M opens the window from there.
- A track page starting its song on navigation: Spotify's own, the same with no extension.
- Repeat not responding: Spotify refuses it on the free account.

## E. In place of Spotify's own Miniplayer (2026-12-21)
Spotify's web Miniplayer went live the day after the round above. Ours now takes its place; video
goes to Spotify's window. E1 to E9 ran in the owner's own Chrome (Spotify hides its window from
automated browsers) with tools/live/probe: the real button and window code, made-up lines. E10 on
ran in the test browsers with the full dev kit build.

| # | Case | Result |
|---|------|--------|
| E1 | Spotify's bar button hidden, ours in its place before full screen | ✅ "Open Miniplayer" display none, ours next to "Enter full screen" |
| E2 | Video podcast, our button (real click) | ✅ Spotify's window opens with the video (425 wide); ours shows "Close mini player" |
| E3 | Our button again | ✅ Spotify's window closes, the video back in Now Playing, Spotify's own state "Open Miniplayer" again; opening again works |
| E4 | Spotify's window open, a song starts | ✅ our button turns to "Open mini player"; one press: Spotify's closes, ours opens, Spotify's state resets |
| E5 | Then a video starts with ours open | ✅ the video plays in Now Playing (found broken first, fixed: see below) |
| E6 | Alt+Shift+M | ✅ opens ours (a song), in Chrome and Firefox |
| E7 | Spotify's "Open in Miniplayer" over a video, ours open | ✅ passes through: Spotify's window takes over, ours closes, our button shows it open |
| E8 | Ours keeps its title | ✅ "Singable" (Spotify's page renamed it "Spotify MiniPlayer" before the fix) |
| E9 | Extension turned off | ✅ our button gone, Spotify's shown again |
| E10 | Full build, Chrome: K-pop song, button and shortcut, music keeps playing through 4 toggles | ✅ 43 lines, romanized with Hangul beneath |
| E11 | Full build, Chrome and Firefox: video podcast where Spotify's window is unavailable | ✅ ours opens with the episode (15 seconds back and forward); the video stays in the page |
| E12 | Firefox: a stand-in with Spotify's test id and sign (its Firefox button shows only outside automation) | ✅ hidden; a click on a button with its sign opens and closes ours, Spotify's handler never runs |
| E13 | Spotify's window opening by itself on leaving the tab | ➖ the tab switch can't be made from Claude in Chrome; its outcome (Spotify's window open with a song) is E4 |

Found and fixed:
- With Spotify's window open on a video, the button read "Open": Spotify moves the video into its window. A video there counts now.
- Ours opened straight over Spotify's: its page then took ours for its own and kept the next video "Playing in Miniplayer", out of the page. Spotify's is closed first now, ours 150 ms later in the same click.
- Spotify's page renamed our window when its own closed: ours keeps "Singable".

Not a bug: Spotify's video window showing its Premium prompt at 425×244. Chrome's "Claude started debugging" bar takes 60 px of the window while Claude in Chrome is attached; listeners get 300.

## F. Lines as in Spotify's lyrics view (2026-12-21)

After reading Spotify's lyrics code (docs/mini-player-findings.md), three changes to the mini
window: the lines start at the top (no empty band at a song's start), the sung line goes to the
middle (was 35%), and the glide is the browser's own smooth scroll, as Spotify's view uses.
These supersede the "35%" and "0.3 s" in B3, B4, B37, D1 and D2.

| # | Case | Result |
|---|---|---|
| F1 | Song start, 380×300, Chrome | ✅ first line just under the edge fade; lit line walks down (20%, 48%), then the lines glide with it at 49–50% |
| F2 | Sizes 300×220, 380×300, 292×421, 520×600, 600×240, 720×280, 1000×320, 560×160 (strip): start, a seek mid-song, the end | ✅ start at the top; after a seek the lit line at 49–51%; the last line rises to the middle; the strip unchanged |
| F3 | Glide length, Chrome | ✅ 130–180 ms for 42–63 px (Spotify's view: 183 ms for 68 px) |
| F4 | Firefox, 380×300 | ✅ same placement; glides 550–585 ms, Firefox's own: the same call times the same in Spotify's page and in our window (606 ms for 60 px, 650 ms for 115 px) |
| F5 | O / R / T | ✅ pressed in Spotify's tab with its lyrics open, the window follows; pressed in the window, nothing (only Space and Alt+Shift+M are handled there) |

Not rechecked live this round: reduced motion (jumps, by the code: `behavior: 'instant'`) and
line clicks (the same follow as a seek).

### F, second round: the end of a song, O/R/T, wide and strip (2026-12-21)

| # | Case | Result |
|---|---|---|
| F6 | Last lines, 380x300 | ✅ Chrome: the scroll stops at the bottom, the last lines light at 75% then 88% (Spotify's view: 74%, 88%); Firefox: 77%, 89% |
| F7 | Song ending into the next | ✅ Chrome and Firefox: the old lines stay where they were until the next song's arrive, then one jump to its top. Cause of the old flash, recorded: Spotify's bar shows the next song's length a frame before its place goes to 0:00 |
| F8 | O / R / T in the window, Spotify's lyrics view closed | ✅ Chrome and Firefox: O original, R romanized, T translated, each in the window at once; Shift+T ignored |
| F9 | Wide 990x350, 1000x320, 720x280, 600x240 | ✅ cover 190, 173, 135, 95 px under the left column's height; lyrics column 656 px at 990 (was about 610); Firefox 1000x307: cover 162, lyrics 692 |
| F10 | Strip 560x200, 560x160, 400x160, 560x120, 560x90 | ✅ the next line beneath the sung one at every height; before the first line, the first one; cover 50 to 88 px with the height; Firefox 560x157 the same |
| F11 | Strip, playing | ✅ each line change: the sung line rises (sk-rise), the new next one rises in (sk-rise-next) |
| F12 | Reduced motion, mid-song | ✅ each line change one single-frame jump |
| F13 | Click on a line two below | ✅ lit at once, glides to the middle in about 320 ms |

### F, third round: the wide layout tried four ways, and all three lines (2026-12-21)

- Wide, at 682x212 (the owner's), 600x225, 760x250, 720x280, 996x318 and 951x335, four versions
  captured and measured: as built; letters at 10% of the height; a 56 px cover beside the name;
  a cover beside the name filling the height. Kept as built: the small cover beside the name
  left 62 to 185 px empty between the name and the controls, the filling one cut the song's
  name at all six sizes, and the bigger letters showed one whole line fewer (3, not 4).
- All three lines (translated, the Korean and the romanization beneath), TWICE "Dance The Night
  Away": the sung line in the middle, nothing clipped, at 682x212, 380x300, 300x220, 520x600 and
  996x318. The strip always dropped the third line: it now shows it wherever it fits (560x200,
  560x160 with the next line beneath too, 400x160, 400x130, 560x100); 300x100 keeps two at 14 px.

### F, fourth round: between songs, recorded frame by frame (2026-12-21, Chrome, 682x212)

- Next from the window, five times: Spotify's bar shows the next song's length and 0:00 0.6 s
  after the press, but its name only 0.7 s to 6 s later (the long waits on a poor connection).
  The window used to jump the old song's lines to their top in between, then to the new song's.
  Now the old lines stay where they were (line 20, line 7 in the recordings) until the new
  song's come, then one jump to its top.
- A song ending by itself (from 2:57 of 3:02): the old lines stay on the last line until the next
  song's come, then one jump. The earlier fix (F7) is kept: the song's clock goes back to 0:00 a
  moment before the bar changes at all.
- Previous mid-song (0:16): the same song from its start, no wait; the lines glide to the top.
- Both rules are one function now (`betweenSongs` in lines.ts), with tests: a new length later
  than 15 s into a song is the song's own, corrected; on repeat the same song goes to its top
  after 2 s; a seek from the window is never taken for a song change.
- Seen on the way, not ours: Spotify's player stuck at 0:00 or 0:35 with the Pause button on,
  Next doing nothing, and a seek that undid itself, all while the connection lost 25 to 67% of
  its packets (Cloudflare WARP and Tailscale running). The window followed the bar throughout.
- Harness: the test browser's settings were lost on every extension reload and every start (an
  install starts the storage afresh), three times while the owner was testing. `install()` now
  reads them first, puts them back, and keeps a copy in .live/kept-settings.json; Spotify's page
  is tried four times at start on a poor connection.

### F, fifth round: Spotify's Queue and Connect panels (2026-12-21, Chrome)

- With the Queue or Connect panel in the Now Playing card's place, Spotify loads no lyrics: the
  window was blank, with no word, from the second song on (0 lyrics requests across Next presses;
  the first song had lines Spotify had loaded ahead while the card showed). Sidebar hidden
  altogether: Spotify still loads them (1 request a song), as noted before.
- Fixed: the window asks the page for the song's lyrics, and the page asks Spotify as it last did.
  Queue open: Next, one request (200), 49 lines. Queue open since the page loaded: the address
  built from Spotify's details request, 200, 66 lines for the song playing (the first ask came
  before the page had anything to go by; the second, 4 s later, did it). Connect open: Next, the
  new song's 68 lines. Spotify's lyrics view, opened after, shows the same song's lines (65 with
  words and 3 empty, the window 66).

### F, sixth round: modes, resizing, long titles, and Firefox (2026-12-21)

- O, R and T in the window, all three lines on, Super Shy, at 682x212, 560x160, 380x300 and
  300x220: the sung line in the middle each time (49 to 54%; 30% in the strip, the next line
  beneath), nothing outside the window. A three-part line at 300x220 is 59 px in a 118 px box.
- Resized while playing, 0.25 s a step, through 300x220, 340x180, 420x160, 560x200 (strip),
  560x260, 480x420, 520x600 (large), 700x600, 900x320 and back to 682x212: the sung line in the
  middle at once at every step, nothing clipped.
- A long title (34 letters, "THE GIRLS (BLACKPINK THE GAME OST)"): whole at 300x220, 380x300,
  520x600 and in the strip; cut with "…" in the wide layout (682x212, 1000x320), as Spotify's
  player bar cuts it; never outside the window.
- Firefox: the Queue open, three Next presses, each new song's lines (two asked for by the
  window); the strip at 560x160 with all three lines, ten readings over eight lines, each whole
  with the next one beneath. Between songs, five recordings, one jump each. Firefox showed the
  next song's length while the clock still read 0:18 and 0:42: a new length late in a song now
  counts as a correction only once it has stayed 2 s.

### F, seventh round: the buttons in a narrow window (2026-12-21)

- At the owner's 240x440 the play button was an oval (31.7 x 38 px) and the others 30 px wide: the
  four buttons, the play button and the spacer that keeps it in the middle, with 14 px gaps, need
  238 px; the row had 208, and the browser shrank every button. Now the buttons never shrink: the
  gaps narrow first (to 6.5 px at 240, Chrome's narrowest window), then the spacer. Measured at
  240x440, 260x300, 300x220, 380x300, 682x212, 1000x320 (wide), 420x600 and 520x600 (large), and
  the strip: every button full size, the play button round and in the middle of its row.

### F, eighth round: the layout for each shape of window (2026-12-21)

Measured with a layout lab: the window's own page (a snapshot, one-part English and three-part
Korean lines) in frames of any size, the screen being too small for the larger windows; then live
at the sizes the screen allows, in Chrome and Firefox.

- Three layouts compared at 72 sizes: the stack (song row, lines, progress, controls), the wide one
  (cover, name and controls in a column on the left, the lines down the whole height on the right)
  and cover-left with the progress and controls in one row under the lines. The last never showed
  more whole lines at the same letter size than the wide one; it was dropped.
- Wide was used only from twice as wide as tall (and 560 px). From 480 px and 1.4 times as wide as
  tall it shows more lines at the same or bigger letters, and a real cover: 480x260, 2 three-part
  lines beside a 115 px cover where the stack showed 1 under a 40 px one; 600x320, 7 lines (English)
  where the stack showed 5. Now wide from there; narrower, the lines' column is under 200 px.
- Large windows that wide (760x480, 1000x600, 1200x760) are wide too, with a 240-360 px column and
  letters sized by the lines' column: the same letters as the large stack (30 at 1000x600, 38 at
  1200x760), more lines, a 240-346 px cover where the stack had 56. A square-ish large window keeps
  the stack and its bigger letters (760x760: 38 px).
- A strip narrower than 420 px left the line 52 px (240 wide) to 170 px (380): words one to a row.
  It now shows no cover there; the line has 130-270 px, whole at 240x120, 300x180 and 380x160.
- Every size: nothing outside the window, the play button round, the title whole or with "…".

### F, ninth round: the strip, the same lines as every size (2026-12-21)

- The owner couldn't scroll the lines in a strip (330x99), and then asked why its sung line sat at
  the top, not in the middle as in the other sizes. Both came from the strip's own one-line view:
  the sung line alone, or with the next beneath it (the pair centred, so the sung line above the
  middle), every other line hidden. Two fixes on top of it (wheel steps, then a scroll mode that
  brought the lines in while scrolling) were not the scroll of the other sizes, and are out.
- Now the strip has the lines of every other size: the sung line in the middle, the ones before and
  after it fading into the soft edges, the same glide from line to line, the browser's own scroll,
  and back to the sung line once 5 s have passed since the last scroll. It keeps only its row
  layout and the fit of a sung line too tall for it (its last part, then smaller letters).
- Checked live at 330x99: the sung line at 49% three times running, the lines before and after it
  showing; a 60 px wheel move scrolled 60 px, -200 px scrolled back 200; after 5 s the next line
  change brought the sung line back to 49%. A sung line with two more (made-up) parts kept all three
  at 76-96 px in the 96 px strip.
- Found on the way: the window is a page of its own, so its events are not the opener's
  WheelEvent (instanceof false); anything checking an event's class must check its type.

### F, tenth round: Sync (2026-12-21)

- The owner asked how to get back after scrolling far from the sung line. There was no way but to
  wait: the lines went back 5 s after the last scroll, and only at the next line change (a long
  gap between lines kept them away). Spotify's lyrics view has a Sync button for it (read from its
  page: a white pill, its sound-wave icon before the word, centred 16 px above the foot of the
  lines, 48 px tall); the window now has it, at its own button size (32 px; 28 in a strip; 48 in
  a large window), shown while the sung line is out of the lines' area after the listener's scroll.
  Sync glides back however far, as Spotify's does. The lines also go back 5 s after the last
  scroll now without waiting for a line change.
- Checked live at 330x99, 380x300, 755x227 and 520x600: Sync shown once scrolled away, hidden
  while the sung line is in view; pressed, the lines glided back (the sung line at the middle in
  0.8 s) and Sync went; left alone, back in about 5 s between lines.

### F, eleventh round: how quickly the window keeps up (2026-12-21)

- Frames: 61 a second in the window and in Spotify's page alike (16.7 ms apart, the longest 17.7),
  nothing throttled. The word sweep and the glide between lines run every frame; a line with word
  times changes on the frame it starts (measured: letters lit at the singing pace, frame by frame).
- A line with no word times changed only on the window's 250 ms tick: up to 250 ms late, 125 on
  average, where the page's own lyrics view aims a timer at the next line's start. The window now
  does the same. Measured with dev-build stamps on each line (its start and the clock reading it
  lit at): 10 lines lit 3 to 5 ms after their start; the one line right after a resume 309 ms,
  before the clock had a fresh reading.

## G. Release preparation (2026-12-21)
| # | Case | Result |
|---|---|---|
| G1 | Version 4.2.0 in package.json, the lockfile and both release manifests | ✅ |
| G2 | Type check, all unit tests | ✅ tsc clean; 41 files, 646 tests |
| G3 | Release builds, Chrome and Firefox: no dev kit code | ✅ no `__skDev` in either |
| G4 | Mozilla's checker on the Firefox build | ✅ 0 errors, 1 warning (the known `Function` in the Japanese analyzer) |
| G5 | Store listing, four languages: the mini player paragraph, NetEase in the privacy paragraph; Chrome's five-repeat limit | ✅ "lyrics" 5, "K-pop" 4, "Spotify" 7 |
| G6 | Store image of the mini player in en, id, es, pt_BR, and the README picture | ✅ real captures of the window (wide, strip), line half filled, album cover as the window shows it |

The capture script took a region of the screen at first and caught the desktop beside the
window; those two files were deleted unused, and the script now takes only the window's own page.
