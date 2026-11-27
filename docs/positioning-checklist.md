# Positioning checklist: Singable for K-pop fans

The plan, in one line: one segment, **K-pop fans abroad who play Spotify in a browser**; one
sub-category, **romanized lyrics inside Spotify** (the fan's Han/Rom/Eng lyric video, in the
player); one promise, **Sing along to K-pop on Spotify**. J-pop and anime fans are the second ring,
Indian-language listeners a later campaign of their own. The name stays Singable.

Why, in short: translating Spotify lyrics is crowded and closing (Translatify has 10,000 users,
Spotify translates on phones and has a switched-off translation flag in its web player), while no
Spotify extension above 100 users romanizes besides this one. The listing's visitors already
cluster in Spotify's top K-pop countries. The reasoning, figures and sources are in the strategy
doc: https://claude.ai/artifact/WAEDshGJu3n7n6niUVMRhK

Branch: `positioning-singable`. Ships with the store update already pending, never on its own.

## In the repository

- [x] **Name line and summary** (wxt.config.ts): "Singable – K-pop & J-pop Romanized Lyrics for
      Spotify" (53 of 75); "Sing along to K-pop and J-pop on Spotify: every line romanized, in its
      own script and in your language, in time with the song." (126 of 132).
- [x] **The same two lines in Indonesian, Spanish and Brazilian Portuguese** (`_locales`), about a
      fifth of the listing's visitors. Spanish opens "Canta con Singable", which ties the name to
      "sing" (see "The name in Spanish" below).
- [x] **README**: tagline "Sing along to K-pop on Spotify"; the opening about one listener; features
      in the order all three lines, romanized, translated, then the rest; its images of all three
      lines and of a translation are now a K-pop song (the Tamil one moved to "Every other script").
- [x] **llms.txt, index.md, _config.yml, package.json**: the same first sentence.
- [x] **PROBLEM.md**: who it is for, as rings (K-pop, then J-pop and anime, then everyone else).
- [x] **docs/store-listing.md**: title, summary, description, screenshot order and captions for
      Chrome, Edge and Firefox; the three localized listings.
- [x] **Icon**: the Korean 아 becoming an A (same idea and sound as the Tamil அ, read by the target).
- [x] **Banner, tile, marquee, social preview**: the new tagline; Korean and Japanese first.
- [x] **Screenshots 1, 2, 4 and 5** in the new order with the new captions, from captures already
      taken (`../store-assets-singable/`; the earlier images are in `previous/`).
- [x] **Screenshot 3**, "In your language, not only English": a K-pop song translated into
      Indonesian, captured in the test Chrome. All five store screenshots are ready.
- [x] **Korean romanization checked on real songs, and its engine replaced**: 1,230 words from 23
      K-pop songs (LRCLIB). The library wrote 없어 "eopsseo", 필요해 "pillyohae", 연인 "yeonnin",
      꿈인가 "kkumninga", 확인 "hwakgin": sounds that aren't sung, in some of the commonest words of
      lyrics. Korean is now romanized by our own engine (src/background/text/korean.ts,
      tests/unit/korean.test.ts); it differs from the library on 35 of the 1,230 words, each read
      and each a correction. ROMANIZER_VERSION is 8, so cached lines are made again.
- [x] **Japanese romanization checked on real songs**: 124 common words and 1,063 phrases from
      20 J-pop and anime songs (LRCLIB), run through the extension's own worker in the test Chrome.
      Fixed: a small っ between two parts of a word ("natsu cha" → "natcha", "patsu to" → "patto")
      and at a word's end ("etsu" → "e"); the は of 実は, 本当は, では, こんにちは ("jitsuha",
      "hontouha" → "jitsu wa", "hontou wa", "konnichiwa"); a long katakana o ("hiirou", "kouhii" →
      "hiiroo", "koohii"); ん before b, m, p as fans write it ("zembu", "ummei", "sempai" → "zenbu",
      "unmei", "senpai"); 身体 "karada". Left as they are: readings the dictionary picks wrongly
      for a few words with two readings (降り止む "ori yamu", 輩 "tomogara", 真っ新 "masshin"), and
      15 of the 1,063 phrases have a rare kanji the dictionary can't read (Google reads those in
      the extension).
- [x] **The popup in Singable's colours**: same layout and switches, ink, indigo and saffron instead
      of Spotify's black and green (Spotify's rules bar its green from logos, not from screens, so
      this is brand, not compliance). The switcher on the lyrics keeps Spotify's look: it sits
      inside Spotify's view.
- [x] **The extension's own words in Indonesian, Spanish and Brazilian Portuguese**, matching the
      localized listings: popup, switcher, notes on the lyrics, shortcut names
      (`src/shared/i18n.ts`, `public/_locales`; `tests/unit/locales.test.ts` checks every file).
      Seen live in Chrome started in Indonesian (`SK_UI_LANG=id` for the harness). Written by
      Claude, not checked by native speakers.
- [x] **The copy leads with what a new install shows**: romanized with the original beneath
      (the default since 2026-11-09), and "Han/Rom/Eng, one switch away" second, in the README,
      the four store descriptions, the first two screenshots and the banner (its mock no longer
      shows a translation line under the switcher, which all three lines would hide).
- [x] **CHANGELOG**: the new description under Unreleased.
- [x] **Store copy after the user test** (2026-11-27, four personas: an Indonesian K-pop fan, a
      J-pop fan, a Brazilian parent, a Tamil listener). K-pop still leads; what it cost the others
      is softer: J-pop gets a concrete example (は as "wa") and no "too"; the fourth heading names
      Tamil and Hindi; the 20 AI languages are named; every description says where lyric lines go
      (Google Translate, Singable's server) and that the server keeps no IP address; Han/Rom/Eng
      is explained where it first appears; the Indonesian and Portuguese wording the testers
      tripped on is replaced (docs/store-listing.md).
- [x] **Screenshots rendered again** (2026-11-28): captions 2, 4 and 5 as the user test asked;
      screenshot 1 in a browser window with Singable's button; the Tamil capture retaken with
      today's spelling; full localized sets for Indonesian, Spanish and Portuguese (captions and
      translation lines in each language). To upload with the next store update.
- [x] Build for Chrome, Firefox and Edge; unit tests (445); typecheck; Mozilla's checker (0 errors,
      the 1 known warning). The dev kit build ran in the test Chrome (romanizing, translating into
      Indonesian, all three lines). The store builds' name from `_locales` is seen first in the
      Firefox test build below.

## For the owner (outside the repository)

- [ ] **Test for a few days in your everyday Firefox**: the test build is signed with your own
      Mozilla key (docs/development.md, "A test build in your everyday Firefox"); switch the store
      version off meanwhile. Everything below waits for that.

- [ ] Paste the new listings and images into the Chrome, Edge and Firefox dashboards, with the
      store update.
- [ ] Rename the GitHub repository (old links redirect), its description and social preview.
- [ ] Read each fan community's self-promotion rule before posting there. (Reddit is blocked for
      Claude's browser, so these could not be read for you.)
- [ ] Optional and free: ask on HiNative or WordReference how the English word "singable" sounds
      to a Dominican or Venezuelan. A language question only, no product named.

## After the update is live

- [ ] **Ten reviews from K-pop and J-pop fans.** Today: 15 ratings on Chrome, none naming K-pop;
      one one-star rating with no text on Firefox.
- [ ] Answer Spotify's romanized-lyrics idea thread (1,298 votes, still open), saying you are the
      developer.
- [ ] A ten-second screen recording for each major comeback, on the day; Spotify Wrapped week in
      early December.
- [ ] A tip to fan media (allkpop, Koreaboo, Soompi); Product Hunt under the new name.
- [ ] **The check on the target, two weeks after the update is live in Chrome**: `npm run stats`
      in `server/`, new songs added up by source language. Korean and Japanese on top confirms the
      target. Anything else on top means look closer, not that the target is wrong: the counter
      sees each new song once, and only people who show translations with AI on, so it leans
      against K-pop.
- [ ] Move to the second ring (J-pop and anime in the headline) once the ten reviews are in.

## Deliberately not done

- No count of repeat plays: the privacy policy says nothing about a lookup is kept.
- No new site and no new features: on Spotify the sub-category is empty; on YouTube Music Better
  Lyrics has 80,000 users.
- Nothing about earning (set aside by the owner, 2026-11-23).
- No feature removed. Script restoration and missing lyrics stay; they leave the headline.

## The name in Spanish

"Singar" is vulgar in Cuba, the Dominican Republic and Venezuela (the Spanish Academy's
dictionary) and Peru (the dictionary of Americanisms). Judged a minor risk from dictionaries and
brand precedent (Singer, "Sing 2"), not by a native speaker: Cuba has no Spotify, and Venezuela
and Peru are 1.4% of the listing's visitors. Spanish copy opens with "Canta con Singable".

## Claims to keep honest

- Not "the only": MusicMax (69 users) romanizes Korean inside Spotify too.
- Not "Spotify can't translate": it does on phones.
- The AI translation tests were judged by Claude, not native speakers: no "beats Google".
- The Indonesian, Spanish and Portuguese lines were written by Claude, not checked by native
  speakers.
- Never "karaoke", except in "formerly Spotify Karaoke".
- The AI languages the listings name are the server's `TARGETS`: change both together.
