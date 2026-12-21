# Translation server

AI translations for Singable: a Cloudflare Worker and one Durable Object. Each song is
translated once, by Gemma 4 on Cloudflare Workers AI or, when its free day is spent, Gemini 3.1
Flash-Lite (`src/providers.ts`), and kept for everyone. A song the server already has
is shown straight from it, and Google isn't asked; a new song shows Google's translation first
and this one when it's ready.

```
extension (a song's lyrics load, translations shown)
  GET /v1/translation/<target>/<fingerprint>      fingerprint = SHA-256 of the song's lines
        |
Worker (src/http.ts)   {translations} from the data centre's cache, else D1; {translations: null} if none
                       (read only: no lines, no listener, nothing queued, nothing written;
                        "none" is remembered in the data centre for 5 minutes)

extension (song on screen, no translation from the lookup)
  POST /v1/translate {v, target, language, lines}
        |
Worker (src/http.ts)   translated already? -> 200 from the data centre's cache, else D1   (nothing written)
        |  not yet
Durable Object (src/translator.ts, src/backlog.ts)
        worker free and nothing waiting ahead -> translated now -> 200
              (not ready within 25 s -> 202; the translation carries on and is kept)
        otherwise -> joins the backlog -> 202 {queued, position}
        alarm: works through the backlog, most listeners first, 2 at a time -> D1

extension (a song no other source has synced lyrics for)
  GET /v1/lyrics?title=&artist=&duration=
        |
Worker (src/lyrics.ts) the data centre's cache, else NetEase: songs within 3 s, no instrumentals,
                       the singer's own first, lyrics of up to 3 -> 200 {candidates}
                       (kept in the data centre a week, "none" a day; never in D1;
                        a request that fails within 2 s is asked once more;
                        NetEase unreachable -> 502, nothing kept)
```

The lyrics route only passes the question on to NetEase Cloud Music, which answers no request
from a browser extension (no CORS headers): the extension asking it directly would need a new
permission, and Chrome turns an extension off until each user approves a new one. The
extension's own matcher picks the song from the candidates.

- **Lookups are the common request, and the cheap one.** Every song a listener loads with
  translations on is looked up once (the extension remembers the answer: a translation for a
  week, "none" for six hours). They never reach the Durable Object. On Cloudflare's free plan
  the limit they count against is 100,000 Worker requests a day, cached answers included;
  see "Look after it" for what happens at the limit.
- **The backlog** keeps every song asked for that has no translation yet, with its lyrics,
  ordered by listeners (each counted once a day) then age. One Durable Object owns it, so
  it never asks the AIs for more than `CONCURRENCY` songs at a time. A song's lyrics are deleted
  as soon as it's translated; a song nobody asked for in 30 days leaves with its lyrics; a song
  the AI fails three times is dropped, but only while the AI is known to work (a song
  translated within the hour). Otherwise the song keeps its place: five different songs
  failing in a row means the AI is down, and songs wait for it (`src/backlog.ts`, top).
- **Translated songs cost nothing to serve.** They're answered from Cloudflare's cache in the
  data centre (about 90 ms), else the database, with no writes. Only new songs reach the
  Durable Object and write anything, so the free plan's limits are spent on new songs.
- **Nothing about the listener is kept.** Songs are found by a SHA-256 hash of their lines.
  Listener counts and the per-listener limits use a salted hash of the address that changes
  every day, deleted the next day. An IPv6 address is counted by its /64 (`visitorAddress` in
  `src/core.ts`), since one connection can use any address in it; IPv4 as it is.
- **Bounded spending.** `DAILY_OUTPUT_TOKENS` caps the AI's output per UTC day; at the limit
  the backlog waits until midnight UTC. One address can add `DAILY_SONGS_PER_VISITOR` new
  songs per day (100) and `DAILY_CHARS_PER_VISITOR` characters of new songs (150,000, counting
  each song's distinct worded lines; a usual song has one or two thousand, the largest allowed
  15,000). Past either, 429 with `Retry-After` until midnight UTC. Only a song with no
  translation and not yet in the backlog counts: translated songs, and songs someone else
  already queued, are free. Leaving `DAILY_CHARS_PER_VISITOR` out, or "0", means no size limit.
- **Not too fast.** The `ratelimits` binding in `wrangler.jsonc` (`RATE_LIMITER`) allows each
  listener about 30 requests a minute to `/v1/translate`, cached songs included; beyond that,
  429 with `Retry-After: 60`. Cloudflare counts it per location and approximately, so the daily
  limits remain the exact ones. Remove the block and nothing is rate-limited; the code doesn't
  need it. **Not enforced in production as of 2026-11-23** (checked again that day: 195 requests in under a minute from one address, none refused): Cloudflare accepted the binding
  and the Worker calls it, but 45 requests in a few seconds with one key at one location (and
  some 200 over ten minutes) were all answered `{"success": true}` (it limits as configured
  under `wrangler dev`). A known Cloudflare bug, open and unanswered since 2026-10-06, reported
  by several others on live workers.dev sites: github.com/cloudflare/workers-sdk/issues/16097.
  The binding stays: it costs nothing and starts limiting when Cloudflare fixes it. The daily limits above don't depend on it. A limiter
  that throws is let through and logged (`rate limiter failed: ...` in `npm run tail`).
- **Answers within 25 seconds.** The extension stops waiting after 40 s and the AI can take
  longer (45 s a try, and it retries), so a request waits at most `ANSWER_WITHIN_MS`
  (`src/backlog.ts`) for its translation, then gets 202. The translation carries on and is
  stored as usual; an alarm 30 s later picks the song up again should the Durable Object have
  been evicted meanwhile.
- **Requests over 64 KB are refused** (413): by `Content-Length` before the body is read, then
  by the bytes actually received.
- **Only the extension, from a browser.** Requests from a website's origin are refused before
  any work. Tools outside a browser can still call it; the daily limits bound them.
- **Kind to the AI.** Repeated lines are asked once, a busy AI is waited for (1.5 s, then 4 s),
  and a few empty lines in an answer just fall back to Google's on the device.

## Set up (once)

```bash
cd server
npm install
npx wrangler login                                   # opens Cloudflare in your browser
npx wrangler d1 create spotify-karaoke-translate     # put the database_id it prints in wrangler.jsonc
                                                     # (the Durable Object needs no setup: deploying creates it)
npm run db:remote                                    # creates the tables
npx wrangler secret put GEMINI_KEYS                  # Gemini API keys, comma-separated (optional)
npx wrangler secret put IP_SALT                      # any long random string
npm run deploy                                       # prints the server's address
```

Then put that address in `src/shared/ai.ts` (`DEPLOYED`) and release the extension. It is
deployed at `https://spotify-karaoke-translate.uno-worker.workers.dev` (2026-11-11). Workers AI
needs no key. To change the Gemini keys later, run `npx wrangler secret put GEMINI_KEYS` again: no
redeploy or extension release needed. A refused key shows at the top of `npm run stats`.

## Develop

```bash
cp .dev.vars.example .dev.vars    # your key and a salt; never committed
npm run db:local
npm run dev                       # http://localhost:8787
npm test                          # needs Node 22.13 or later
```

The tests run the server's SQL on a real SQLite engine: Node's built-in `node:sqlite`, behind
two small stand-ins in `test/sqlite.ts` for the Durable Object's `SqlStorage` and for D1
(`test/sql.test.ts`; D1's tables come from `schema.sql`). Node prints an `ExperimentalWarning`
about SQLite when they run; that is expected. `test/backlog.test.ts` keeps its faster
in-memory store for the backlog's own logic.

**Changing the Durable Object's tables.** Its SQLite already exists in production, and
`CREATE TABLE IF NOT EXISTS` leaves an existing table as it is. Change `SCHEMA` in
`src/sqlstore.ts` for new databases, add a guarded step to `migrate` there for the existing
one (as for `seen.chars`), and a test that starts from the old tables. It runs each time the
Durable Object starts; nothing needs running by hand. (D1's `schema.sql` is separate:
`npm run db:remote` applies it.)

A dev build of the extension can use it: `WXT_AI_SERVER=http://localhost:8787 npm run build:devkit`
(`WXT_AI_SERVER=off` builds without AI translations).

## Look after it

- **Told on Discord** (`src/alerts.ts`): set a webhook once, in THA Studio's #moderator-only
  (channel settings > Integrations > Webhooks > New Webhook > Copy Webhook URL), then
  `npx wrangler secret put ALERT_WEBHOOK` and paste it. It posts when AI translations stop
  (five different songs failed in a row), when they're back, and when a Gemini key is refused
  (each at most once every 6 hours), and every day at 00:15 UTC a summary of the day before:
  songs per model, given up, Gemma's share of its free neurons, what waits, what rests. No
  summary in the morning means the Worker itself is broken. Without the secret, messages
  only go to the log. `GET /v1/backlog` shows the same health (`ai`) at any time.

- **What happened:** `npm run stats`. Every request adds one data point to Workers Analytics
  Engine (`src/stats.ts`, the `singable_stats` dataset): how it was answered (from the data
  centre's cache, the database, the AI, queued, refused, and why), the song's language and
  the one it is read in, its lines and how long it took. Never who asked. So do the backlog's
  events (queued, translated, busy, failed, dropped, gave-up), per pair of languages, with the
  AI's tokens. The script shows the cache's hit rate per language, new songs per pair, why
  requests to NetEase failed (`search http 503`, `lyrics timeout`...), and every
  outcome by day. It reads Analytics Engine with a read-only API token you make once
  (Account Analytics: Read) and keep out of the repo: `export CLOUDFLARE_STATS_TOKEN=...`, or
  a line in `server/.dev.vars.stats` (ignored by git). Without one it shows only D1: the AI's
  tokens per day, the songs cached, and the events D1 held before 2026-11-30.
  `GET /v1/backlog` shows how many songs are waiting and being translated now. `npm run tail`
  streams the live log, where failures are explained.
  Analytics Engine takes 100,000 data points a day on the free plan, as many as Workers takes
  requests; the backlog adds about four per new song. D1 isn't used for counts: a write per
  request would reach its 100,000 rows a day, after which every query fails until midnight
  UTC, translations included.
- **The free plan's limits** (Workers & Pages > spotify-karaoke-translate > Metrics in
  Cloudflare's dashboard; the account's plan page lists the limits). The one to watch is
  **requests: 100,000 a day**, which lookups count against: every listener whose language is
  in `TARGETS` makes one per song (in `npm run stats`; worth a look when a day passes
  50,000, half the limit). Nothing is billed at the limit:
  Cloudflare stops answering until midnight UTC, and the extension falls back to Google's
  translations (it pauses asking, 1 to 30 minutes at a time). When the daily total nears the
  limit, the levers that cost nothing are the two memories that keep lookups down: how long
  the extension remembers "none" (`NONE_TTL` in its `src/background/text/ai.ts`, 6 hours) and
  how long a data centre does (`MISSING_TTL_S` in `src/http.ts`, 5 minutes).
- **Translations from before the lookup by fingerprint** are stored under keys made from the
  lines themselves; lookups don't find them, so those songs (85 on 2026-11-14) are translated
  again the next time someone opens their lyrics. The old rows are unused.
- **Remove a song's translation** (a takedown request): compute its key with `cacheKey` in
  `src/core.ts` from its lines, then `DELETE FROM translations WHERE key = '…'`. Copies in
  Cloudflare's data-centre caches expire within a day, and on listeners' devices within a week. A song still waiting in the backlog
  leaves it within 30 days unless someone asks for it again.
- **A song the AI can't translate** (it answers unusably three times running) is remembered
  for a week by its key, with no lyrics, and refused with 409 meanwhile; the extension keeps
  Google's translation. A new prompt version, or `DELETE FROM given_up` in the Durable
  Object, has such songs tried again at once.
- **The order lines are asked in** is the song's, except that a line which only repeats part
  of its neighbour goes last (`askOrder` in `src/core.ts`): asked right after that
  neighbour, it was translated with the neighbour's words in it.
- **Change the prompt** in `src/prompt.ts` (both AIs get the same one), and bump `PROMPT_VERSION` in `src/core.ts` when
  the change should retranslate songs already cached. The prompt names the script to write
  in: without that sentence the AI often answered in another language or script (measured
  2026-11-23, `../docs/ai-translations-check.md`); `inTargetLanguage` in `src/languages.ts`
  rejects what still slips through.
- **Change the models:** `WORKERS_AI_MODEL` and `GEMINI_MODEL` in `wrangler.jsonc`; the order
  and the rests are in `src/providers.ts`. Cached translations are kept, each with the model
  that made it. How the two were chosen: `../docs/ai-provider-plan.md`.
- **More target languages:** `TARGETS` in `wrangler.jsonc`, then deploy: a comma-separated
  list of the extension's language codes (`../src/shared/languages.ts`, where their names
  come from too), or `*` for all of them. The extension keeps no list: it asks for the
  listener's language and remembers a "target language not served" for a day, so a language
  added here reaches everyone within a day, with no update of the extension. Removing one
  stops new translations into it at once; cached ones on listeners' devices last a week.
