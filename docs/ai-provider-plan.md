# Plan: a new AI behind the translation server

Written 2026-11-30, after the Gödel Machines key was revoked on 2026-11-29. Since then no song has
been translated: every AI call gets "401 key revoked", and listeners see Google's translations
instead.

## What was tested

The test used 15 real songs from LRCLIB, covering 12 of the language pairs listeners read in:

| From | Into |
|---|---|
| Japanese | English, Spanish |
| Korean | English, Chinese, Spanish |
| English | Indonesian, Spanish, Portuguese, Arabic |
| Telugu, Hindi (romanized), Vietnamese, Russian | English |
| Tagalog | Indonesian |

Every song went through the server's own prompt, the same answer checks (line count, target
script) and the same retry. The translations were read blind by Claude, who is not a native
speaker of most of these languages.

| Model | Where | Songs done | Median time | Blind read | Cost |
|---|---|---|---|---|---|
| **Gemma 4 26B** | **Cloudflare Workers AI** | 14 of 15 (one Telugu song: one line too many, twice) | 15 s | **level with Gemini 3.1 Flash-Lite**: preferred on 4 songs, Gemini on 2, the rest even | **free**: about 20 neurons a song, so about 500 songs a day in the free 10,000 |
| **Gemini 3.1 Flash-Lite** | Google AI Studio | **15 of 15**, first try | **2.6 s** | the most consistent of the three Gemini models: best or tied on 8 songs, worst on 2 | free tier; $0.25 / $1.50 per 1M tokens on a paid plan |
| Gemini 3.6 Flash | Google | 14 of 15 (one "busy" error) | 15 s | best on 5 songs, worst on 5 (meaning shifts) | $0.75 / $3.75 |
| Gemini 3.5 Flash-Lite | Google | 15 of 15 | 1.6 s | wrote whole songs in lower case without apostrophes; left English lines untranslated | $0.30 / $2.50 |
| Gemini 2.5 Flash-Lite | Google | none | n/a | closed to new users (404) | n/a |
| Gemma 4 through Google | Google | 2 and 7 of 15 | over 1 min | thinking can't be turned off there; timeouts and "high demand" errors | n/a |
| DeepSeek V4.1 Flash | Workers AI | not tried | n/a | n/a | paid plan only |

The two finalists made faults of the same kind:
- Gemini kept a Korean phrase as it was in a Spanish line.
- Gemma left a Korean "우-우" in Korean script.
- Both mistranslated the same Japanese line in "Lemon", so that line may simply be hard.

## The recommendation: Gemma on Workers AI first, Gemini when it runs out

The owner's first idea was Gemini first, with Workers AI when Google runs out. The test favours the
other order:

- **Same quality.** On these 15 songs the two read the same.
- **Enough capacity.** Gemma on Workers AI covers about 500 new songs a day for free. The server sees about
  300 new songs a day, counting the songs Spotify loads ahead.
- **Nothing kept.** Workers AI keeps nothing ("zero data retention" on the model's page) and
  needs no key, so no key can be revoked. Google's free tier keeps what it is sent, may have people
  read it, and trains on it.
- **Fewer of Google's terms come into play.** Google's terms say no apps likely used by people
  under 18 (K-pop fans include many teenagers), and only paid services for users in the EEA,
  Switzerland and the UK. With Gemini as the overflow only, little traffic reaches Google at all.
- **Speed doesn't matter here.** Listeners see Google's translation first and the AI's replaces it
  when ready. A 15-second wait is invisible, and a new song waits in the backlog anyway.

Gemini then takes the songs Gemma can't do:
- whatever arrives after the day's 10,000 neurons are spent;
- a song Gemma answers unusably twice;
- the times Workers AI is busy or down.

If both are unavailable, listeners keep Google's translation, as today.

## What changes

### Server (`server/`)

1. **`src/prompt.ts`**: the prompt and the answer reader move out of `deepseek.ts`, unchanged.
   `PROMPT_VERSION` stays at 2, so every song already translated is kept.
2. **`src/workersai.ts`**: Gemma 4 26B through the Worker's `AI` binding, with:
   - thinking off (`chat_template_kwargs: {enable_thinking: false}`);
   - JSON answers;
   - temperature 0.3, as now.

   A run-out daily allowance (Cloudflare's "used up your daily free allocation" error) rests it
   for an hour, then it is tried again: the allowance is counted over the last 24 hours, not per
   UTC day as Cloudflare's docs say (seen 2026-12-01), so it comes back as old requests age out.
3. **`src/gemini.ts`**: Gemini 3.1 Flash-Lite through `generateContent`, with:
   - `thinkingLevel: minimal`;
   - JSON answers;
   - the prompt as the system instruction.

   The keys take turns, one per request. How each answer from Google is handled:

   | Google answers | What happens |
   |---|---|
   | per-minute limit | try the next key now |
   | daily quota spent | that key rests until midnight Pacific, when Google's free quota resets |
   | 401 or 403 (a key refused) | that key rests for a day, and is counted (see Stats) |

4. **`src/providers.ts`**: the order.
   - Workers AI first, then Gemini.
   - An unusable answer from one is asked of the next before the song is given up.
   - What is resting, and until when, is kept in the Translator's own storage, so a restart
     doesn't forget it.
5. **Each translation records the model that made it** (the `model` column already exists).
6. **Config:**
   - `CONCURRENCY` goes from 2 to 4. The limit of 2 came from Gödel's key; Workers AI and Gemini
     allow more.
   - `API_BASE`, `MODEL` and the `API_KEY` secret go.
   - New: the `"ai"` binding, and a `GEMINI_KEYS` secret (the ten keys, comma-separated, from
     `server/.dev.vars.gemini`).
   - `DAILY_OUTPUT_TOKENS` stays as a safety cap.
7. **`src/deepseek.ts`** is deleted. Gödel Machines is no longer used.

### Stats (`npm run stats`)

- A sixth column on each backlog event: the provider that answered (`workers-ai`, `gemini`).
- New counts:
  - songs per provider per day;
  - neurons spent per day;
  - providers resting (`quota`, `key-refused`).
- A key or provider refused is shown at the top of `npm run stats`. A revoked key would then show
  the same day, not a day later as this time.

### Privacy policy (`PRIVACY_POLICY.md`) and the store privacy form

- **The AI:** Gödel Machines becomes Cloudflare Workers AI, which keeps neither the lines nor the
  translation. Add Google's Gemini API, for when Workers AI's daily allowance runs out. Google may
  keep, review and train on the lines it is sent; nothing about the listener is sent.
- **Counts out of date since the 2026-11-29 deploy.** Two lines are already wrong:
  - "one request in fifty adds one to a count": every request is now counted;
  - "a count of the day's new songs for its pair": each count now also holds the outcome, the
    languages, the number of lines and how long it took, never anything about who asked.
- The links at the end: Gödel Machines goes; Google's Gemini API terms are added.
- `docs/store-privacy-form.md` gets the same changes for the next store update.

### Tests

- **The two clients:** a fake `AI` binding and a fake `fetch`.
  - Thinking is off.
  - Answers are read.
  - Each error is put in the right class: busy, quota spent, key refused, other.
- **The order:**
  - Workers AI first.
  - Gemini when it rests, when it is busy, and after an unusable answer.
  - A rest lasts until the right time, and survives a restart.
  - The keys take turns, and a refused key is skipped.
- **The backlog:** the model is recorded with each translation, and the provider in each event.
- **Before deploy:** a local run (`wrangler dev`) of the same 15 songs, through both providers.

## Rollout

1. Build and test locally, then commit. Nothing goes live yet.
2. **On the owner's go-ahead:**
   - put the `GEMINI_KEYS` secret on the Worker;
   - deploy;
   - delete the `API_KEY` secret.
3. Check it live:
   - one new song translates;
   - `npm run stats` shows `translated` rising and the provider column filled in;
   - the next morning, look at songs per provider and neurons spent.
4. Push, and publish the privacy policy change with it. The policy is read from the repository, so
   the change is public as soon as it's pushed.

The songs given up during the outage aren't lost: the next time one is played, it is queued again.

## Open points

- **Gemini's free limits per model.** These are behind AI Studio's sign-in (Rate limits page), so
  they're unknown here. They only matter once Workers AI's daily allowance is spent.
- **Google's terms** (under-18s, EEA, Switzerland and the UK, and the rule against getting around
  limits with many keys) apply to whatever reaches Gemini. This was raised, and the owner chose to
  use Gemini. With Workers AI first, only overflow reaches it.
- **Telugu and the other Indian scripts.** Gemma's one failure was a Telugu song. Indian-language
  songs are worth a closer look once it's live.
