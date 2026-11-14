# AI translations from a backlog: design

Status: built and deployed 2026-11-11 (branch `ai-translations`). Replaced "translate on
request" in `server/` with a backlog of songs that one worker translates at its own pace.
Code: `server/src/backlog.ts` (the logic), `translator.ts` (the Durable Object), `http.ts`
(the front door), `sqlstore.ts` (the backlog's storage).

## Goals

1. **Stay within the AI key's limits.** It takes 2 requests at a time and has a daily output
   allowance. One worker never asks for more than the key allows.
2. **Better translations over time.** Nobody waits on the worker, so it can later afford a
   slow, careful pass for the songs people play most (not built yet: see Later).
3. **Nothing gets worse for the listener.** Google's translation shows first. A song the server
   already has is instant on any listener's first play.

## What the listener sees

| Situation | What happens |
|:--|:--|
| Someone played the song before and it's translated | AI translation at once (data-centre cache, about 90 ms; else the database) |
| New song, worker free | Translated right away; AI translation within seconds (1 to 6 s measured) |
| New song, worker busy | Google's translation. The song joins the backlog; its AI translation shows the next time it's played once ready (the extension asks again at most every 10 minutes) |
| Any song whose lyrics load while translations into English are shown (2026-11-14) | Looked up by a fingerprint of its lines (`GET /v1/translation/en/<sha256>`): the server's translation at once if it has one, and then Google isn't asked at all; nothing is queued by a lookup |
| Translations not shown (Romanized, Original) | Nothing is sent |
| A song Spotify only fetched ahead of time, not translated yet | Only the fingerprint; its lines are sent when it is on screen |

## How it's built

- **Translated songs never reach the backlog.** The Worker answers them from Cloudflare's cache
  in the data centre, else D1, and writes nothing. So the free plan's limits (100,000 requests
  and 100,000 database writes a day) go only to new songs.
- **One Durable Object owns the backlog** (its own SQLite: songs waiting, with their lyrics;
  who asked today; today's usage). Being one instance, it knows exactly how many songs are
  being translated: no locks, no races. Its alarm is the worker: it wakes when there's work,
  takes songs in turn (most listeners first, each counted once a day, then oldest), at most
  `CONCURRENCY` at a time, and sleeps until midnight UTC when the day's allowance is spent.
- **Worker free** means fewer than `CONCURRENCY` songs being translated and nothing waiting
  ahead; the request then translates the song itself and answers with it.
- **Results** go to D1 (`translations`), where the Worker reads them, and the song leaves the
  backlog with its lyrics. Stats (`events`, `usage`) are written only for backlog work.
- **Failures:** a busy AI is waited for (1.5 s, then 4 s), and the song stays queued without
  counting a try. An unusable answer counts a try; after 3 the song is dropped. A song nobody
  asked for in 30 days is dropped with its lyrics (daily clean-up, cron at 00:15 UTC).

Measured 2026-11-11 (live): four new songs sent at once, two translated at once, two queued;
the queue was empty 15 seconds later and all four were then served from cache or database.

## Extension

- Asks only for a song a lyrics view shows (`Song.onScreen`, set by the view), never one
  Spotify fetched ahead of time. That roughly halves requests compared with before.
- A `202 queued` answer: Google's translation stays. The background remembers the song as sent
  (a week) and answers "queued" itself for 10 minutes; after that the next play asks again.

## Numbers (current key: 1,000,000 output tokens a day; 900,000 set aside)

- About 330 output tokens a song: about 2,700 new songs a day before the backlog grows.
- Throughput isn't the limit: 2 at a time at 5 to 7 seconds a song is well over 10,000 a day.

## Privacy and legal

- Lyrics are stored on the server while a song waits (deleted once translated, or after 30
  days). The privacy policy says so.
- The server learns which songs are asked for (an anonymous count per song), never who asked.
- Takedown: delete the song's row in D1 (data-centre copies expire within a day).

## Later

- **Careful pass:** re-translate the most-played songs with reasoning on, in spare allowance.
  Build only if a blind test (fast vs careful, about 15 songs) shows it clearly better. It
  needs popularity for songs already translated, which the cache path doesn't record today:
  sampling one in N cache hits to the Durable Object would provide it.
