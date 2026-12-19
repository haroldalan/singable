# Lyrics benchmark, 2026-12-19

What the songs our segment plays need from a lyrics source. 381 songs from six Spotify playlists (Korean and Japanese charts, K-pop, J-pop, anime), run on the live harness with `tools/live/bench.mjs` and summed by `tools/live/bench-report.mjs`. Each copy is judged against Spotify's own lyrics: words (shared 4-letter runs, the native script romanized first) and timing (line starts within 1 s). Numbers only; no lyrics are kept.

## What it says

- **Romanizing Spotify's own lyrics is the job.** Spotify has lyrics for 79% of these songs, all but one synced, and only 3% of the non-Latin ones come romanized.
- **Our search is accurate.** Where it could be checked against Spotify (297 songs) it took the right lyrics every time but one unsure song. YouTube Music supplies nine in ten.
- **The gap is new anime songs.** Spotify has no lyrics for half of Anime Now (49 of 98) and we find 31 of them. Elsewhere Spotify lacks few and we find nearly all.
- **NetEase fills that gap.** Where neither Spotify nor our sources have lyrics, NetEase has 17 of 21, each the same title, singer and length (checked by hand). With it, songs Spotify lacks go from 58 of 79 found to 75 of 79. It adds nothing on the 9 songs Spotify romanizes.
- **NetEase needs a way in.** It sends no CORS headers: calling it from the extension means a new host permission, and on Chrome that disables the extension until each user accepts it. Built 2026-12-20 through our server instead (`server/src/lyrics.ts`, `src/background/lyrics/netease.ts`), asked only when no other source has a synced copy. A Cloudflare Worker reaches NetEase (tested from Mumbai only, 30 requests at once with no slowdown); live, the extension found 12 of 17 gap songs through it, the other 3 having reached YouTube Music since the run, and 2 that nobody has.
- **Matching notes for a NetEase source:** NetEase lists an instrumental version with the same length beside many anime songs; fan covers come up under the same title (ILLIT); take the singer's own release first.
- **Unison:** one-line copies (青のすみか) and one wrong song (Darling · D.O.). Never used by us here, as YouTube Music came first, but a one-line copy shouldn't win if it ever does.
- 8 songs left out: Spotify wouldn't send their lyrics to the harness on repeated tries.

381 songs from 6 playlists (Top 50 - South Korea, Top 50 - Japan, K-Pop ON! (온), Gacha Pop, Anime Now, Anime On Replay), 2026-12-19. Errors: 8.

## All songs (381 songs)

**Spotify**

- Has lyrics: 302 (79%); synced: 301
- Songs in a non-Latin script with Spotify lyrics: 264; Spotify's lines romanized: 9 (3%)

**Our search, as if Spotify had nothing**

- Finds a copy: 355 (93%); synced: 353; mostly in the song's script (non-Latin songs): 256 of 314
- Against Spotify's lyrics (297 songs): right 296, unsure 1, wrong 0
- By source: YouTube Music 319, LRCLIB 29, Unison 7
- Spotify has none (79): we find 58, synced 57

**Each source**

| Source | Has it | Synced | In the song's script | Right / unsure / wrong |
|---|---|---|---|---|
| YouTube Music | 324 (85%) | 322 | 226 of 287 | 266 / 2 / 0 |
| Unison | 63 (17%) | 48 | 25 of 42 | 58 / 1 / 3 |
| LRCLIB | 308 (81%) | 303 | 206 of 267 | 284 / 0 / 0 |
| NetEase | 243 (64%) | 243 | 179 of 212 | 191 / 1 / 0 |

**What NetEase would add**

- Fills a gap in our search (none, unsynced only, or wrong): 20: ヒロイン · back number; Irreplaceable · Stray Kids; シェルター · 紫 今; 夢心地 · TOOBOE; 君に、いつか。 · 明くる夜の羊; コンテンポラリーダンス · PompadollS; 重力級拘束ラブ · JELEE; どこにもいけないまま · aruma; まばたき · ミーマイナー; 悲しみさえ大人びて · amazarashi; 日々を越えて · 明くる夜の羊; エメラルド · はしメロ; 未来の足跡 · 310; 声 · yutori; 夢泳少女 · JELEE; まだ嘘にならない · レイニ; ReaL · Soala; パルス · 秘めごと; UNTAMED · I.ADORE; movin'on · Faulieu.
- Spotify romanized and no copy in the song's script from our sources: 9; NetEase has one: 0
- NetEase copies our matcher took that look wrong: 0

**Our misses**

- The Adult I Dreamed Of · 머무르: nothing found
- Irreplaceable · Stray Kids: nothing found
- 輝夜姫 · TOMONARI SORA: nothing found, Spotify has none
- シェルター · 紫 今: nothing found, Spotify has none
- Pinot noir · iVy: nothing found, Spotify has none
- RESPAWN!! · 角巻わため: nothing found, Spotify has none
- 夢心地 · TOOBOE: nothing found, Spotify has none
- 君に、いつか。 · 明くる夜の羊: nothing found, Spotify has none
- コンテンポラリーダンス · PompadollS: nothing found, Spotify has none
- 名も無き詩人のように · Mika Nakashima: nothing found
- 重力級拘束ラブ · JELEE: nothing found, Spotify has none
- どこにもいけないまま · aruma: nothing found, Spotify has none
- MAX METTLE MODE · Konomi Suzuki: nothing found, Spotify has none
- まばたき · ミーマイナー: nothing found, Spotify has none
- 悲しみさえ大人びて · amazarashi: nothing found
- 日々を越えて · 明くる夜の羊: nothing found, Spotify has none
- エメラルド · はしメロ: nothing found, Spotify has none
- ハレルヤ · Mai Kuraki: nothing found
- 未来の足跡 · 310: nothing found, Spotify has none
- 声 · yutori: nothing found, Spotify has none
- 夢泳少女 · JELEE: nothing found, Spotify has none
- まだ嘘にならない · レイニ: nothing found, Spotify has none
- ReaL · Soala: nothing found, Spotify has none
- パルス · 秘めごと: nothing found, Spotify has none
- UNTAMED · I.ADORE: nothing found, Spotify has none
- movin'on · Faulieu.: nothing found, Spotify has none

**Unsure (to listen to)**

- Kyouran Hey Kids!! · THE ORAL CIGARETTES: LyricFind via YouTube Music, latin, cover 0.38, own 0.27, timing 0.13

## Top 50 - South Korea (50 songs)

**Spotify**

- Has lyrics: 50 (100%); synced: 50
- Songs in a non-Latin script with Spotify lyrics: 39; Spotify's lines romanized: 4 (10%)

**Our search, as if Spotify had nothing**

- Finds a copy: 49 (98%); synced: 49; mostly in the song's script (non-Latin songs): 22 of 38
- Against Spotify's lyrics (49 songs): right 49, unsure 0, wrong 0
- By source: YouTube Music 44, LRCLIB 3, Unison 2
- Spotify has none (0): we find 0, synced 0

**Each source**

| Source | Has it | Synced | In the song's script | Right / unsure / wrong |
|---|---|---|---|---|
| YouTube Music | 46 (92%) | 46 | 19 of 36 | 45 / 1 / 0 |
| Unison | 12 (24%) | 7 | 2 of 6 | 12 / 0 / 0 |
| LRCLIB | 49 (98%) | 49 | 22 of 38 | 49 / 0 / 0 |
| NetEase | 21 (42%) | 21 | 5 of 14 | 21 / 0 / 0 |

**What NetEase would add**

- Fills a gap in our search (none, unsynced only, or wrong): 0
- Spotify romanized and no copy in the song's script from our sources: 4; NetEase has one: 0
- NetEase copies our matcher took that look wrong: 0

**Our misses**

- The Adult I Dreamed Of · 머무르: nothing found

## Top 50 - Japan (50 songs)

**Spotify**

- Has lyrics: 49 (98%); synced: 49
- Songs in a non-Latin script with Spotify lyrics: 48; Spotify's lines romanized: 0 (0%)

**Our search, as if Spotify had nothing**

- Finds a copy: 50 (100%); synced: 49; mostly in the song's script (non-Latin songs): 46 of 49
- Against Spotify's lyrics (49 songs): right 49, unsure 0, wrong 0
- By source: YouTube Music 45, LRCLIB 5
- Spotify has none (1): we find 1, synced 1

**Each source**

| Source | Has it | Synced | In the song's script | Right / unsure / wrong |
|---|---|---|---|---|
| YouTube Music | 45 (90%) | 45 | 41 of 44 | 44 / 0 / 0 |
| Unison | 7 (14%) | 5 | 6 of 6 | 7 / 0 / 0 |
| LRCLIB | 48 (96%) | 47 | 45 of 47 | 47 / 0 / 0 |
| NetEase | 38 (76%) | 38 | 36 of 37 | 38 / 0 / 0 |

**What NetEase would add**

- Fills a gap in our search (none, unsynced only, or wrong): 1: ヒロイン · back number
- Spotify romanized and no copy in the song's script from our sources: 0; NetEase has one: 0
- NetEase copies our matcher took that look wrong: 0

## K-Pop ON! (온) (48 songs)

**Spotify**

- Has lyrics: 42 (88%); synced: 42
- Songs in a non-Latin script with Spotify lyrics: 30; Spotify's lines romanized: 4 (13%)

**Our search, as if Spotify had nothing**

- Finds a copy: 47 (98%); synced: 47; mostly in the song's script (non-Latin songs): 8 of 33
- Against Spotify's lyrics (41 songs): right 41, unsure 0, wrong 0
- By source: YouTube Music 45, Unison 2
- Spotify has none (6): we find 6, synced 6

**Each source**

| Source | Has it | Synced | In the song's script | Right / unsure / wrong |
|---|---|---|---|---|
| YouTube Music | 45 (94%) | 45 | 8 of 32 | 39 / 0 / 0 |
| Unison | 19 (40%) | 15 | 0 of 10 | 17 / 1 / 1 |
| LRCLIB | 47 (98%) | 45 | 7 of 33 | 41 / 0 / 0 |
| NetEase | 26 (54%) | 26 | 3 of 16 | 21 / 0 / 0 |

**What NetEase would add**

- Fills a gap in our search (none, unsynced only, or wrong): 1: Irreplaceable · Stray Kids
- Spotify romanized and no copy in the song's script from our sources: 4; NetEase has one: 0
- NetEase copies our matcher took that look wrong: 0

**Our misses**

- Irreplaceable · Stray Kids: nothing found

## Gacha Pop (72 songs)

**Spotify**

- Has lyrics: 56 (78%); synced: 56
- Songs in a non-Latin script with Spotify lyrics: 50; Spotify's lines romanized: 2 (4%)

**Our search, as if Spotify had nothing**

- Finds a copy: 69 (96%); synced: 68; mostly in the song's script (non-Latin songs): 54 of 62
- Against Spotify's lyrics (56 songs): right 56, unsure 0, wrong 0
- By source: YouTube Music 61, LRCLIB 6, Unison 2
- Spotify has none (16): we find 13, synced 12

**Each source**

| Source | Has it | Synced | In the song's script | Right / unsure / wrong |
|---|---|---|---|---|
| YouTube Music | 61 (85%) | 60 | 47 of 55 | 50 / 0 / 0 |
| Unison | 17 (24%) | 15 | 12 of 14 | 17 / 0 / 0 |
| LRCLIB | 60 (83%) | 58 | 44 of 53 | 54 / 0 / 0 |
| NetEase | 51 (71%) | 51 | 38 of 45 | 42 / 0 / 0 |

**What NetEase would add**

- Fills a gap in our search (none, unsynced only, or wrong): 1: シェルター · 紫 今
- Spotify romanized and no copy in the song's script from our sources: 2; NetEase has one: 0
- NetEase copies our matcher took that look wrong: 0

**Our misses**

- 輝夜姫 · TOMONARI SORA: nothing found, Spotify has none
- シェルター · 紫 今: nothing found, Spotify has none
- Pinot noir · iVy: nothing found, Spotify has none

## Anime Now (98 songs)

**Spotify**

- Has lyrics: 48 (49%); synced: 48
- Songs in a non-Latin script with Spotify lyrics: 47; Spotify's lines romanized: 1 (2%)

**Our search, as if Spotify had nothing**

- Finds a copy: 77 (79%); synced: 77; mostly in the song's script (non-Latin songs): 69 of 76
- Against Spotify's lyrics (45 songs): right 45, unsure 0, wrong 0
- By source: YouTube Music 69, LRCLIB 6, Unison 2
- Spotify has none (50): we find 32, synced 32

**Each source**

| Source | Has it | Synced | In the song's script | Right / unsure / wrong |
|---|---|---|---|---|
| YouTube Music | 71 (72%) | 70 | 62 of 70 | 39 / 0 / 0 |
| Unison | 11 (11%) | 11 | 9 of 10 | 10 / 0 / 0 |
| LRCLIB | 43 (44%) | 43 | 35 of 42 | 37 / 0 / 0 |
| NetEase | 61 (62%) | 61 | 54 of 59 | 29 / 0 / 0 |

**What NetEase would add**

- Fills a gap in our search (none, unsynced only, or wrong): 17: 夢心地 · TOOBOE; 君に、いつか。 · 明くる夜の羊; コンテンポラリーダンス · PompadollS; 重力級拘束ラブ · JELEE; どこにもいけないまま · aruma; まばたき · ミーマイナー; 悲しみさえ大人びて · amazarashi; 日々を越えて · 明くる夜の羊; エメラルド · はしメロ; 未来の足跡 · 310; 声 · yutori; 夢泳少女 · JELEE; まだ嘘にならない · レイニ; ReaL · Soala; パルス · 秘めごと; UNTAMED · I.ADORE; movin'on · Faulieu.
- Spotify romanized and no copy in the song's script from our sources: 1; NetEase has one: 0
- NetEase copies our matcher took that look wrong: 0

**Our misses**

- RESPAWN!! · 角巻わため: nothing found, Spotify has none
- 夢心地 · TOOBOE: nothing found, Spotify has none
- 君に、いつか。 · 明くる夜の羊: nothing found, Spotify has none
- コンテンポラリーダンス · PompadollS: nothing found, Spotify has none
- 名も無き詩人のように · Mika Nakashima: nothing found
- 重力級拘束ラブ · JELEE: nothing found, Spotify has none
- どこにもいけないまま · aruma: nothing found, Spotify has none
- MAX METTLE MODE · Konomi Suzuki: nothing found, Spotify has none
- まばたき · ミーマイナー: nothing found, Spotify has none
- 悲しみさえ大人びて · amazarashi: nothing found
- 日々を越えて · 明くる夜の羊: nothing found, Spotify has none
- エメラルド · はしメロ: nothing found, Spotify has none
- ハレルヤ · Mai Kuraki: nothing found
- 未来の足跡 · 310: nothing found, Spotify has none
- 声 · yutori: nothing found, Spotify has none
- 夢泳少女 · JELEE: nothing found, Spotify has none
- まだ嘘にならない · レイニ: nothing found, Spotify has none
- ReaL · Soala: nothing found, Spotify has none
- パルス · 秘めごと: nothing found, Spotify has none
- UNTAMED · I.ADORE: nothing found, Spotify has none
- movin'on · Faulieu.: nothing found, Spotify has none

## Anime On Replay (96 songs)

**Spotify**

- Has lyrics: 89 (93%); synced: 88
- Songs in a non-Latin script with Spotify lyrics: 80; Spotify's lines romanized: 2 (3%)

**Our search, as if Spotify had nothing**

- Finds a copy: 96 (100%); synced: 96; mostly in the song's script (non-Latin songs): 79 of 87
- Against Spotify's lyrics (89 songs): right 88, unsure 1, wrong 0
- By source: YouTube Music 86, LRCLIB 10
- Spotify has none (7): we find 7, synced 7

**Each source**

| Source | Has it | Synced | In the song's script | Right / unsure / wrong |
|---|---|---|---|---|
| YouTube Music | 87 (91%) | 87 | 70 of 79 | 79 / 1 / 0 |
| Unison | 13 (14%) | 9 | 6 of 10 | 11 / 0 / 2 |
| LRCLIB | 93 (97%) | 93 | 74 of 84 | 87 / 0 / 0 |
| NetEase | 67 (70%) | 67 | 56 of 60 | 61 / 1 / 0 |

**What NetEase would add**

- Fills a gap in our search (none, unsynced only, or wrong): 0
- Spotify romanized and no copy in the song's script from our sources: 2; NetEase has one: 0
- NetEase copies our matcher took that look wrong: 0

**Unsure (to listen to)**

- Kyouran Hey Kids!! · THE ORAL CIGARETTES: LyricFind via YouTube Music, latin, cover 0.38, own 0.27, timing 0.13

- ytm: median 1663 ms, slowest 6149 ms
- lrclib: median 334 ms, slowest 7375 ms
- unison: median 169 ms, slowest 10007 ms
