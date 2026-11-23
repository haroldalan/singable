# Positioning checklist: Spotify Karaoke becomes Singable

The plan, in one line: aim at **Indian-language listeners first** (people who love songs in languages
they don't speak or scripts they can't read, in India and abroad), K-pop and J-pop fans second; lead
with **romanization**, then translation, then the real script; rename to **Singable**, "for Spotify".

Why, in short: translation alone is now a commodity (Spotify translates on mobile; Translatify and
others translate on the web), romanization inside Spotify's own lyrics is nearly unserved, Indian songs
are the ones Spotify handles worst, and Spotify's guidelines say an app name "should not include
'Spotify'" (Blockify's extension was disabled over its name until renamed).

Branch: `positioning-singable`, from `ai-translations`. Ships with the store update already pending
(docs/store-privacy-form.md and the rest of that list), never as a release of its own.

## In the repository

- [x] **Name, user-visible only**: manifest name and description (wxt.config.ts), the popup's title and
      heading, the popup's AI line, the credit in Spotify's lyrics footer ("LRCLIB · Singable"), the
      header LRCLIB sees, THIRD_PARTY_NOTICES, package.json's description.
- [x] **Deliberately unchanged** (renaming them would break updates, open tabs or the AI server):
      the Firefox add-on id `spotify-karaoke@example.com`, the store ids, message tags
      (`spotify-karaoke-next`, `spotify-karaoke:takeover`, the dev kit's), the style id, console
      prefixes, storage keys, the translation server's address and its D1 database, the npm package
      name, and GitHub links (they redirect after the repository is renamed).
- [x] **README**: new opening (one promise, the order romanize → translate → real script → the rest),
      Indian songs first, "for Spotify" and "formerly Spotify Karaoke", the non-affiliation line kept.
- [x] **llms.txt, index.md, _config.yml, PRIVACY_POLICY.md, SECURITY.md, CONTRIBUTING.md,
      CODE_OF_CONDUCT.md, docs/**: the new name; history ("ported from Spotify Karaoke 3.1.6") kept.
- [x] **Store listings drafted** in docs/store-listing.md: title, short description, full description,
      screenshot order and captions, for Chrome, Edge and Firefox.
- [x] **Icon**: keep the idea (a Tamil அ becoming an A), drop Spotify green on a black circle, which
      Spotify's guidelines forbid. Indigo with a saffron அ and a white A (tools/brand/icon.swift);
      Spotify's green stays only in the popup's switches, which follow Spotify's settings look.
- [x] **Per-language counter on the server** (deployed 2026-11-23, version c22abd02): each new song adds one to
      the day's count for its pair of languages (`song-ta-en`); `npm run stats` lists the last 30
      days' pairs. It counts new songs, not plays (lookups carry only a fingerprint). It fills once this update reaches the stores: the store
      version (4.0.0) doesn't use the AI server.
- [x] **CHANGELOG**: the rename under Unreleased.
- [x] Build for Chrome, Firefox and Edge; unit tests (431, server 65); Mozilla's checker (0 errors,
      the 1 known warning).
- [x] A live look at the popup and the lyrics footer in the test Chrome (while capturing the images).

## For the owner (outside the repository)

- [ ] **Check the segment order first**: Chrome Web Store dashboard → users by region and by language.
      If India and diaspora countries (US, UK, Canada, UAE, Singapore, Malaysia) are small next to
      K-pop markets (Philippines, Indonesia, Mexico), swap the two segments; the rest stands.
- [x] The name: the owner confirmed "Singable" (2026-11-23).
- [x] The icon: indigo with saffron (my pick; the owner left the images to me).
- [x] New screenshots, banner, marquee, tile, social preview and README images: real captures in
      the test Chrome, in ../store-assets-singable/ and assets/ (docs/store-listing.md, "Images").
- [ ] Paste the new listings and images into the Chrome, Edge and Firefox dashboards: when we push to
      the remote.
- [ ] Rename the GitHub repository (old links redirect), its description and social preview: when we
      push to the remote.
- [x] Go-ahead to deploy the server's per-language counter (given and deployed 2026-11-23).

## After the update is live (promotion)

- [ ] Answer the existing demand, saying you're the developer: Spotify Community's thread asking for
      Indian lyrics in their own script, the 1,298-vote romanized-lyrics idea, Indian film-music and
      diaspora subreddits.
- [ ] Short screen recordings (Reels, Shorts) of a new Tamil, Telugu or Hindi song switching modes,
      timed to big album releases.
- [ ] First users and reviews from your college network.
- [ ] Product Hunt launch under the new name; a Show HN about the Indic romanization engine.
- [ ] Watch installs by region and the per-script counter; move on to K-pop and J-pop fans once
      Indian listeners are producing reviews.

## Claims to keep honest

- The AI translation tests were judged by Claude, not native speakers: say "AI translations for
  Indian languages", not "beats Google".
- Spotify's own translations are confirmed on its mobile apps only; don't say Spotify has none.
