# Brewing Paddock

F1 news desk and race-data workbench: live standings, every 2026 classification, OpenF1 telemetry,
a stint simulator, a Monte Carlo predictor and the FIA's paperwork decoded.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck
```

Data sources: Jolpica (standings, results, calendar), OpenF1 (telemetry), seven RSS news desks.
A bundled snapshot in `data/snapshot.json` covers the season when Jolpica rate-limits the host.

## Logo

The mark in the header is a file, not code: `public/brand/logo.png`. It is cut
from `logooo.png` in the repo root — the brand's own artwork, 1080×1350 with the
mark centred in transparent padding. Regenerate it (trim to the alpha bounding
box, pad 10%, square, resize) with:

```python
from PIL import Image
src = Image.open("logooo.png").convert("RGBA")
ink = src.crop(src.getchannel("A").getbbox())
side = max(ink.size); pad = int(side * 0.10)
canvas = Image.new("RGBA", (side + pad * 2, side + pad * 2), (0, 0, 0, 0))
canvas.paste(ink, ((canvas.width - ink.width) // 2, (canvas.height - ink.height) // 2), ink)
canvas.resize((512, 512), Image.LANCZOS).save("public/brand/logo.png")
```

The favicon is `app/icon.png`, the same mark on the paper ground. Colour and size
come from `.brand-mark` in `app/globals.css` (26px in the header). A previous
crop shipped an almost-blank file — if the header ever looks empty, check the PNG
alpha channel first, not the CSS.

## Telemetry

`/telemetry` is a picker, not a fixed view: session (recent races, qualifying and
sprints), both drivers, and the exact lap for each. Everything comes from OpenF1:

| Endpoint | Returns |
| --- | --- |
| `GET /api/telemetry/options` | sessions a visitor can choose |
| `GET /api/telemetry/options?session=KEY` | drivers in that session, with the laps each set |
| `GET /api/telemetry?session=&a=&lapA=&b=&lapB=` | the two traces, distance-aligned |
| `GET /api/telemetry` | the fastest two laps of the latest race (first paint) |

OpenF1 throttles bursts, so the whole path is cached in two layers (`lib/cache.ts`):
the isolate's memory and Next's data cache (`unstable_cache`), which survives
instance churn. Sessions live
15 minutes, lap and driver lists 30 minutes, a single lap's car trace an hour,
and a chosen pair five minutes — so switching sessions is normally a cache hit,
not an upstream call. The browser is told the same with `Cache-Control`
(`s-maxage` per route).

Each visitor also gets a light throttle (`lib/rate-limit.ts`): 30 telemetry calls
and 20 forecast calls a minute, 6 model calls a minute and 30 an hour, answered
with `429` and `Retry-After`. On top of that, the site as a whole will only make
12 model calls a minute and 120 an hour, so a public link cannot run up a bill
even if the per-visitor buckets are dodged. Visitors are identified by a first-party `bp-vid` cookie (the
platform does not forward the client IP, so IP is only a fallback for cookie-less
requests), and the counters live in a shared Redis rather than instance memory —
requests land on fresh instances, so in-memory buckets never fill. Set
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (the Vercel Upstash
integration injects `KV_REST_API_URL` and `KV_REST_API_TOKEN`; both names are
read) and every instance counts into the same buckets. Without either, the
counters fall back to per-instance memory, which still stops one instance
hammering upstream but is looser than a real limit. This is a fairness valve, not
security: it stops one person clicking through sessions from spending the OpenF1
allowance the whole site shares.

When upstream still fails, a stale copy (up to 24 hours) is served rather than an
error. A pair that genuinely has no car data returns an error instead of quietly
showing different drivers — the dashboard keeps the previous chart and offers
Retry, and the first paint can always fall back to the bundled
`data/telemetry-brazil-2026.json` pair.

## Strategist

`/strategy` opens with a pre-weekend forecast for the next race: every sensible
plan shape (one, two or three stops, and which compounds) is priced across five weighted
scenarios — three track temperatures plus safety-car variants — and the winners
are grouped into the percentages shown. `GET /api/strategy/forecast` builds it
from the calendar; `POST /api/ai/strategy/forecast` adds the desk's read. Below it,
the record freezes each pre-race call and scores it against the pit log.

The weights are set by late-race conditions, not a flat average
(`scenariosFor` in `lib/strategy-forecast.ts`):

- **Safety cars are timed and circuit-specific.** Each circuit has its own
  deployment probability (Marina Bay 60%, Monza 22%, with a formula fallback for
  tracks without a bespoke profile) and 72% of that exposure sits in the second
  half of the race, weighted towards the final quarter. A safety-car scenario now
  passes a window to the stint model, so a stop is only cheap if it actually
  falls inside the deployment — previously the flag discounted stops on lap 2.
- **Track temperature is weighted by degradation pressure.** A high-abrasion
  circuit shifts weight towards the hot-track outcomes, where fresh rubber late
  is worth more; a low-abrasion one shifts it towards the cool, track-position
  races.
- **Track position is not priced, and that is deliberate.** The model used to
  run each plan against a neutral car and charge a lap rate for every lap spent
  behind it. That reads like an undercut, but it was charged on distance: a plan
  that stopped early paid for the 10–20 seconds it spent back down the road in
  clean air, while a plan that stayed out paid nothing. Deleting the charge
  brought the called first stop closer to the field on every set it was scored
  on — replay mean error 6.75 → 6.38 laps on the eight rounds the replay then
  covered, 2025 9.74 → 8.40, 2024 11.69 → 11.07 — with the stop-count calls
  unchanged. The replay now covers every completed 2026 round, and reads ±8.6
  laps over 22. What an early stop really buys is
  fresh-tyre lap time against the pit loss, which the stint model already
  prices; a traffic term needs the gaps to the cars around the plan, which this
  model does not carry.
- **Three-stop plans appear when the tyre life demands them.** `planShapes`
  prices a three-stop grid only when the hardest dry tyre cannot cover the race
  in two stints (`tyreLife("hard", abrasion) * 1.15 < laps`), so a high-abrasion
  circuit can express the shapes the field actually runs while a one-stop race
  is not buried in plans that cannot win. The grid reads the profile, so a
  corrected abrasion unlocks the shapes on its own.
- **Tyre life scales with abrasion, not just the rate of loss.** `tyreLife` in
  `lib/strategy.ts` divides the base life by the circuit's abrasion, so a soft
  lasts 30 laps at Monaco and 13 at Lusail, and the total drop at the cliff stays
  the same while the clock moves. The cliff check covers every stint, not only
  the last one, so an over-long opening stint is priced instead of passing as
  low risk. The forecast lists the three lives it used in its assumptions.

### Fitting the tyre numbers

`DRY` in `lib/strategy.ts` and the starting-tyre prior in
`lib/strategy-forecast.ts` are not hand-written any more. Two scripts read the
2026 season and replace the guesswork:

```bash
python3 scripts/fit-strategy.py --calibration   # stints, laps, weather, pit log
npx tsx scripts/calibrate-strategy.ts           # price the season, print the hits
```

`fit-strategy.py --year 2025 --calibration` writes that season's answer key
before it fits anything, which is how the 2024–25 holdout numbers below were
produced: 42 races the settings were never fitted on.

`fit-strategy.py` joins every race's stints to the laps they produced and the
track temperature at the time, and removes a (session, lap) and a
(session, driver) fixed effect before fitting. That is what makes the slopes
tyre wear: everything common to the field at a given moment — fuel load, rubber
going down, the track cooling — comes out in the lap effect, and the car comes
out in the driver effect. Fitting raw lap times instead puts the hard compound at
-0.007s a lap, i.e. tyres getting faster with age, because fuel burn and track
evolution are larger than the wear.

What the season supports, and what it does not:

- The **pooled dry slope** is 0.047s a lap per unit of abrasion over 21,294 green
  laps in 22 races. The table is scaled to that level; its compound ordering is
  kept, because the split is not identifiable: teams pick the compound and the
  stint length together, so a soft that lasts is a well-managed soft, and the raw
  per-compound fit puts the soft below the hard. The 13 clean qualifying pairs
  are too few to overrule it.
- **Tyre life is close to where it was.** Longer lives match more of the field's
  stop counts, but they push the called first stop later, and the pinned replay
  floor in `lib/replay-accuracy.test.ts` rejects that trade. The shipped table
  keeps the whole-season replay's mean window error at 8.6 laps over 22 rounds.
- The **soft's offset is the one number set by the plans, not the laps.** The
  same-car race pairs say the soft is 0.19s slower than the medium at equal age,
  which is a statement about who runs softs. At the old 0.55s advantage the soft
  was the fastest finishing tyre at nearly every circuit — the sheet read
  "medium → soft" everywhere and the called first stop was late — and the
  season's stop counts were right 32% of the time. At 0.15s the model finishes
  on the hard where the field mostly does, and gets 59% of the season's stop
  counts on the right shape. The offset was checked on the 2024 and 2025
  seasons, which took no part in any fit: the shape is right 57% of 42 races,
  with log loss 1.023. The pit
  window is not better out of sample, so this is a stop-count gain rather than
  a claim that the called stop now matches the field's.
- The **starting-tyre prior** is counted, not assumed: 58% medium, 32% soft, 10%
  hard across 449 starts.
- The **track-temperature coefficient stays at 0.013**. It cannot be identified
  from lap times — every car sees the same track temperature on a given lap — and
  the stop-count calibration neither prefers nor rejects a smaller value.

`calibrate-strategy.ts` also refits `STOP_TEMPERATURE` in `lib/stop-counts.ts`,
the exponent that flattens the model's stop-count distribution, and
`EXTRA_STOP_RATE`, the chance of one unplanned extra stop. The season's stop
counts score 0.906 nats a race with the likeliest shape right 59% of the time;
the four three-stop races that a clean plan cannot explain are why the
disruption term exists. The whole season's minimum is 2.5 at 0.901, and the
shipped 2.0 sits 0.005 behind it; neither half can tune it, because the first
eleven rounds prefer a sharper 1.4 (0.835 against 0.844) and the last eleven
only flatten further, to 0.913 at 6.7 against 0.968 at 2.0. The 2.0 stays: a
0.005-nat gain fitted on the same races would not justify moving a setting the
2024–25 holdout was measured with. `STOP_PRIOR_WEIGHT` is left
alone — it needs earlier runnings at the same circuit, and 2026 has one running
per circuit, so every prior is null and the season cannot refit it.

The scripts cache OpenF1 responses under `/tmp/bp-openf1`, so a second run is
free, and neither is part of the build.

Below the forecast is the **track record** (`GET /api/strategy/record`,
`lib/forecast-record.ts`): every completed round of the season next to the
official pit-stop log — the winner's stop count, the median stop count and
first-stop lap of the top ten, and whether the favourite's shape matched. The
season is scored whole rather than as a recent window, so the headline figures
are the full record and not only its best recent run. Next to each total sits a
baseline scored on the same rounds — always calling one stop, and always calling
the season's median first-stop lap — so the record says whether the model beats
a flat guess rather than only how often it is right.

The forecast is **frozen before the race**. The first time the next race's
forecast is built before the lights go out, `lib/pre-race-log.ts` writes it to
the shared Upstash store (`bp-forecast/<season>.json`, the same database as the
rate-limit counters) and never touches that entry again, so retuning the model
cannot rewrite what was called that week. Local development has no database, so
the log goes to `.cache/pre-race-log/` there instead. The
stored entry keeps every priced plan, not just the favourite, so a later model
can be compared with the call actually made. `GET /api/strategy/forecast`
freezes the call; if nobody opens the forecast before the race, that round has
no saved call.

Rounds scored against a frozen entry are marked `saved pre-race`; rounds from
before the log existed — and any round nobody visited in time — are rerun with
today's model and marked `replay`. The panel and the payload both say which is
which, so the table is a track record where one exists and an honestly labelled
backtest where it does not. `locked` in the payload is the next frozen call,
waiting on the flag.

The builder is cheap on a cold start: the bundled snapshot answers for rounds it
already covers, live season results and pit logs are fetched in parallel only
for anything newer, and the log is read alongside the schedule rather than after
it.

A round counts as completed from its **scheduled start plus a race window**, not
from its calendar date, so a race that ran on today's date is scored the same
day. The same start-time rule decides `nextRace`: once the lights go out, `/strategy`
and `/predict` roll on to the next weekend on their own (the calendar is cached
for ten minutes, so a new visitor gets the new race within that window;
`/strategy` keeps its old payload until reload, while `/predict` polls — see
[Predictor](#predictor)).

## Predictor

`/predict` runs the seeded Monte Carlo forecast and, below it, the model's own
track record (`GET /api/predict/record`, `lib/predict-record.ts`). Each completed
round is scored on the model's ordering rather than its simulation noise: was the
winner its top pick, was the winner in its top three, how many of the real podium
and top ten did it place. Headline figures are "winner in top three", podium hit
rate and top-ten hit rate across every completed round of the season.

The ranking is frozen before the race by the same log (`bp-predict/<season>.json`)
and `savePrediction`, so rounds called after this shipped are marked `saved` and
cannot be rewritten by a retune. Older rounds are `replay`: the session-first factors are
run on the data available at the time — every round before the target, plus that
round's archived qualifying session, so the replay scores the same grid and lap
deltas the board scores rather than approximating them with grid slots.

Two things the factor gets wrong if left alone. Inside the qualifying factor the
freshest session carries 85% of the weight (`LATEST_QUALI_WEIGHT`, shared with the
walk-forward replay in `lib/model-weights.ts`), with the rolling grid average
carrying the rest: the grid is set hours before the race, in this car at this
track, and diluting it 60/40 meant a back-row start still scored most of a pole
lap's factor. Replaying the season's archived sessions, 85% names the real winner
in 6 of 16 rounds against 4 at 40%, and ranks that winner higher on average. And the board models the cars entered
this weekend — the last completed round's classification — not everyone who has
started a race all season, so the simulation does not spread probability over
stand-ins for a 22-car grid.

**The weight profile follows the weekend.** Before any session the board uses the
season weights. Practice moves it to `PRACTICE_WEIGHTS`: the weekend's running
owns more of the score, but there is no grid to score yet. Once qualifying is
classified it switches to `QUALI_WEIGHTS`, where the session (30%) and the
starting position (28%) together carry most of the score and season form and
championship weight are cut to 18% and 6%. The grid is a handicap in its own
right: a car starting P22 gives away nearly all of that factor however quick its
qualifying lap was, which is the case the season-long ordering could not express.
The handicap is priced on the grid the race starts from: OpenF1's official
post-penalty grid, with qualifying order only as the fallback for a board loaded
before that grid is published and, driver by driver, for any car the published
grid is missing. `scripts/backtest-predictor.ts`
walks the 2024, 2025 and 2026 seasons forward — each race ranked on the rounds
before it plus its own qualifying — and scores every round with the same seeded
`simulateField` win probabilities the board shows, not a separate softmax. It
fits the profile on 2024-25 before checking it on 2026. The session profile
scores 1.390 nats a race on the fit set and 1.506 on 2026, against 1.521 and
1.637 for the season weights; the same session profile without the grid term
scores 1.437 on the fit set. The 2024-25 fit keeps falling slightly to a 40%
share (1.378), but the 28% share chosen before the 2026 check scores best there
(1.506 against 1.523), so it is kept rather than retuned on the holdout.

**The board rebuilds itself once qualifying lands.** The session and the grid
together are 58% of the post-qualifying score, so a ranking simulated on last
round's grid is wrong the moment this weekend's session ends — a pole-sitter is not still the favourite because the
model never saw them qualify. Three things keep it current, none of them needing
a visitor to reload:

- `/api/predict` holds its payload for five minutes per instance, but checks
  `weekendQualiReady` first: if this weekend's qualifying has landed upstream
  since the board was built, the held copy is dropped and the race is simulated
  again on the real grid. The frozen pre-race log is untouched — it is the call
  that was made, not a live number.
- The written read is memoised on the board it describes (round, qualifying
  source and top driver), not on the round alone, so the narrative is rewritten
  rather than left describing the pre-qualifying order.
- `/predict` polls itself, at a cadence set by the budgets rather than by
  impatience: every five minutes from five minutes before the scheduled session
  until the grid is in, and every fifteen minutes otherwise. The route shares the
  visitor's AI bucket (6 a minute, 30 an hour), so once a minute would have spent
  the hourly allowance in half an hour and then locked that visitor out of the
  read; twelve polls an hour during qualifying leave the bucket room. The poll
  matches the server's five-minute hold, so nothing is lost by waiting. A hidden
  tab stops polling and restarts on focus, and a refused (`429`) poll waits the
  `Retry-After` it was given instead of burning the next window. A failed refresh
  never replaces a board already on screen.

## Instagram feed

The homepage cover flow reads from `lib/instagram.ts`. With an
`INSTAGRAM_TOKEN` in the environment it calls the Instagram API with Instagram
Login (`graph.instagram.com/me/media`, cached 30 min); without one it renders the
curated list in `data/instagram.json`, which is what ships today.

To go live:

1. The account must be **Business or Creator** (Instagram app → Settings → Account
   type). Personal accounts cannot be read by any Meta API since the Basic Display
   API was retired on 4 December 2024.
2. Create a Meta app at developers.facebook.com with the **Instagram** product and
   the `instagram_business_basic` permission, then generate a long-lived access
   token for @brewingpaddock.
3. Store it as an environment variable named `INSTAGRAM_TOKEN` under **Project →
   Settings → Environment Variables** in Vercel, ticked for Production and Preview.
4. Redeploy. `GET /api/instagram` shows what the section is serving (source:
   `instagram` or `curated`).

Long-lived tokens last about 60 days; refresh before they expire or the section
falls back to the curated list. The placeholder tiles in `public/instagram/` are
generated brand artwork — replace entries in `data/instagram.json` (or configure
the token) to show real posts.

## Theme and type

The light/dark switch in the header writes `bp-theme` to localStorage and sets
`data-theme` on `<html>`; an inline script in `app/layout.tsx` applies it before
first paint, so there is no flash. Light (white paper, the poster look) is the
default; dark is the option. Every colour is a token
in `app/globals.css` (`--bg`, `--ink`, `--red`, plus the `--wash-rgb` overlay
channel), with the light palette under `:root[data-theme="light"]` — new surfaces
should use those tokens rather than hard-coded hexes.

Display type is **Magistral** (licensed ParaType family, supplied by the brand).
`public/fonts/` holds Latin subsets converted to woff2 from the OTF originals in
`fonnts.com-236668.zip`; regenerate with:

```sh
pip install fonttools brotli
python3 -m fontTools.subset fonnts.com-Magistral_Cond_Extra_Bold.otf \
  --flavor=woff2 --output-file=public/fonts/magistral-cond-extrabold.woff2 \
  --unicodes="U+0020-00FF,U+2000-206F,U+20A0-20BF,U+2122,U+2190-21FF,U+2212"
```

Two tiers in `app/globals.css`: the poster treatment is limited to display-scale
headings (`.hero-title`, `.page-title`, `.race-title`, `.debrief-headline`,
`.section-title`, `.race-card-title`) and uses **Magistral Cond** Extra Bold — the
family ships no condensed italic, so that slant is synthesised. Card-scale
headings (`.module-title`, `.champ-name`, `.telemetry-title`, `.predict-title`)
use Cond Extra Bold upright; 900 italic at card size reads as shouting. Body copy
is Magistral Book, and **Archivo** is only a fallback.

Magistral carries no arrow glyphs, so the stack ends in `JetBrains Mono` to keep
↗ and → consistent. If the licensed files are ever replaced, drop the new woff2s
into `public/fonts/` and keep the `@font-face` block at the end of `app/globals.css`
in step. The "Brewed by Brewing Paddock" footer line is Times New Roman.

## AI

Each module ships a deterministic model that owns the numbers — stint simulation, Monte Carlo,
retrieval over the season archive. A language model adds the written read on top. It never computes a
result, and every prompt is handed only the data block the models produced.

AI is off until a key is present. On Vercel, add these under **Project → Settings →
Environment Variables**, ticked for both Production and Preview, then redeploy (new values are
not applied to an existing deployment):

| Variable | Required | Default |
| --- | --- | --- |
| `GEMINI_API_KEY` | yes (aliases `GOOGLE_API_KEY`, `AI_API_KEY`) | — |
| `AI_MODEL` | no | `gemini-3.5-flash-lite` |
| `AI_API_BASE` | no | `https://generativelanguage.googleapis.com/v1beta/openai` |

Requests use Gemini's OpenAI-compatible chat-completions endpoint with a Bearer key, so any other
OpenAI-compatible endpoint works too (`https://api.openai.com/v1`, OpenRouter, Groq, …). `gemini-2.5-flash`
is deprecated and re-routes after 1 December 2026. The default is `gemini-3.5-flash-lite`; the failover
chain behind it is `gemini-3.1-flash-lite` → `gemini-3.6-flash` → `gemini-3.8-flash`. Only models with a
free tier are listed: `gemini-3.5-flash` is *not* free-tier eligible (the API answers `429` with
`limit: 0`) and the endpoint re-routes it to `gemini-3.6-flash` anyway, so it was a dead link in the
chain. Flash-Lite carries the largest free allowance (15 RPM, 500 requests a day). The client fails
over on 408/429/5xx, timeouts, 404s and empty or truncated replies; it gives up immediately on auth
or billing errors, which would fail the same way on every model. A fallback is visible in the
deployment logs as `[ai] <model> <status>`.

Each read is memoised in the shared data cache for fifteen minutes, so a repeat view costs no model
call — and a model tag you see on screen can be up to fifteen minutes old.

Telemetry has no model call at all: the chart is the explanation, and the panel that asked the model
to narrate it has been removed along with `POST /api/ai/telemetry`.

Where it plugs in:

- `POST /api/ai/strategy/forecast` — rebuilds the race forecast from the calendar, then reads it.
- `GET /api/predict` — adds `read` and the papers' per-driver `notes` to the forecast payload, cached five
  minutes per instance (and dropped early once this weekend's qualifying lands). The notes are a
  follow-up on the papers' finished readings, pinned to `gemini-3.1-flash-lite`.
- `/race/[round]` — extra analysis on the latest round only, so the archive costs nothing.

Without a key, or if a call fails or the budget is spent, each surface falls back to the computed
read and labels itself `model only` rather than erroring. Generation is throttled per visitor
(6/minute and 30/hour) and for the site as a whole (12/minute and 120/hour), counted in shared
Redis rather than instance memory, so a public link cannot spend the owner's credits without
bound. The Redis variables are the `UPSTASH_REDIS_REST_*` pair described under
[Telemetry](#telemetry); without them the site-wide cap is only per instance.

These Vercel variables cover the runtime panels only. The `/papers` job runs in GitHub Actions,
which cannot see them — it reads `GEMINI_API_KEY` from the **repository secret** instead (see
[The FIA papers](#the-fia-papers)).

## The FIA papers

`/papers` turns the FIA's race-weekend paperwork into something readable: upgrades, power-unit
declarations, summons, penalties and classifications, each summarised and linked to the official PDF.

The FIA has no API, so `scripts/fia-reports.mjs` reads the server-rendered document list for the next
event (`fia.com/documents/decision-documents/event/<Event Name>`), downloads the PDFs and extracts
their text with `unpdf`. One model call then classifies the whole batch and writes
`data/fia-reports.json`; without a key, the same file is produced by title-and-text rules tagged
`rules`, so the page never depends on the model being available.

The `.github/workflows/fia-reports.yml` action runs it once a day (and on demand) and commits the
JSON. That is the whole cost model: **one model pass per day, saved to the repo** — opening or
refreshing the page never calls a model.

That model pass happens on a GitHub runner, not on the deployment, so its key comes from the
repository, not from Vercel: **Settings → Secrets and variables → Actions → New repository
secret**, name `GEMINI_API_KEY`. A Vercel environment variable is not visible to the workflow, and
the workflow secret is not visible to the site — the two are set separately. `AI_MODEL` is an
optional repository **variable**; leave it unset to keep `gemini-3.5-flash-lite`. Run it locally
with `GEMINI_API_KEY=… npm run reports:sync` (or a local `.env`), or pin an event with
`FIA_EVENT="Las Vegas Grand Prix" npm run reports:sync`.

Once the key exists, every document still carrying a `rules` reading is re-read — including the
previous round's archive, so turning the key on upgrades the backlog without a manual step. The
batch is chunked (six documents or ~11k characters per request), each chunk is retried across
models, and any document the model leaves out gets its own retry. If a chunk still fails, or a
document remains unclassified, the script exits non-zero and **does not write the file**, so the
action fails instead of quietly committing a weekend of rule readings. `AI_ATTEMPTS` overrides the
per-call attempt count (default 3). PDF downloads back off and retry on 429/5xx; a document whose
PDF cannot be fetched at all is still classified from its title, with a warning in the log.

The papers annotate the race; they are deliberately not an input to the forecast or predictor
numbers. `/predict` reads them the other way round: every driver whose team has an upgrade, a
power-unit change or a penalty in this event's paperwork gets a one-line FYI under their row in the
win-probability list. That is a single follow-up call (`gemini-3.1-flash-lite`, memoised fifteen
minutes) over the finished readings — it never re-reads the PDFs and never moves the probabilities.
`npm run build` imports the committed JSON directly, so the papers page is static.

## Owner access

Two pages are gated: `/strategy` shows visitors only the track record's headline
figures, and `/predict` shows none of the board. The decision is made on the
server (`lib/owner.ts`), so a visitor's HTML never contains the plan sheet or the
forecast, and the premium routes (`/api/predict`, `/api/strategy/forecast`,
`/api/ai/strategy/forecast`, the two record endpoints) answer `401` or a
redacted payload. Nothing is hidden with CSS alone.

There are two ways in, and both need a Clerk session: the **owner** account, whose
email matches `OWNER_EMAIL` (case-insensitive), and any saved **paid pass** on the
signed-in account (see [Taking the payment](#taking-the-payment)). `/unlock` shows
the sign-in; an account with neither is told so and sees the public site
unchanged. Clerk needs
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`, and the check itself is
`isOwner()` in `lib/owner.ts`.

Clerk is optional and loaded lazily (`lib/clerk.ts`, `proxy.ts`): with no keys the
public site renders exactly as before and `/unlock` explains what to set, while a
Clerk error logs and counts as "not the owner" rather than breaking the pages.

Signing out is a real sign-out. The button on `/unlock` ends the Clerk session in
the browser (`signOut()` in `components/OwnerSignIn.tsx`), then `/api/signout`
clears the retired `bp_owner` cookie so a browser that used the old owner-key pass
leaves nothing behind. Non-owner accounts get the same button, so switching
accounts is one click rather than clearing cookies.

There used to be a second door: an `OWNER_KEY` typed into `POST /api/unlock` that
set a long-lived `bp_owner` cookie. It has been removed, and with it every key that
was ever handed out — no request reads that cookie any more, so retired holders
are ordinary visitors again. The header's “Owner” link and `/unlock` (which is
`noindex`) are the whole access path.

## Pricing

The paddock pass is quoted in two currencies: `$2.99 USD` for the headline and
`Rp 49.000 IDR` for Indonesian visitors. `lib/pricing.ts` formats both, and the
paywall and `/unlock` render them; a page passes the price into `PaywallGate` so
no environment value is read in the browser.

Both amounts are optional environment values, read at render time:

- `PASS_PRICE_USD` — dollars, default `2.99`.
- `PASS_PRICE_IDR` — rupiah, default `49000`.

An unset or unreadable value falls back to the default rather than showing `$0`.
The card is charged in **USD**; the rupiah figure is for reference.

### Taking the payment

Checkout is **Stripe-hosted** (`lib/payments.ts`): the browser is sent to Stripe's
own page, so no card data touches this site. Three values turn it on, and without
all three — plus Redis for the entitlement — the offer says "passes open soon" and
`POST /api/checkout` answers `503` instead of failing oddly:

- `STRIPE_SECRET_KEY` — the live secret key, saved as a **Secret**.
- `STRIPE_PRICE_ID` — the monthly **USD** price id (`price_…`) from the Stripe
dashboard. Create the product there; the site does not create prices.
- `STRIPE_WEBHOOK_SECRET` — the signing secret of the webhook endpoint
`https://brewingpaddock.vercel.app/api/stripe/webhook`, subscribed to
`checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated` and `customer.subscription.deleted`.

Flow: `POST /api/checkout` (signed-in only — the pass belongs to a Clerk account)
-> Stripe Checkout with `client_reference_id` set to the Clerk user id -> webhook
-> an entitlement `bp-pass:<userId>` in Redis holding the paid-through date.
`isOwner()` in `lib/owner.ts` now means "may read the paid sheets": the owner
email, or a live pass on the signed-in account. Nothing is granted on the redirect
back from Stripe, only on the verified webhook, and a Redis outage locks the
sheets rather than opening them.

Cancelling in Stripe ends the subscription; the `deleted` webhook removes the
entitlement, so the pass closes at the end of the paid period.

`/pricing` is the sales page. It lists what the pass opens and what stays free,
quotes both prices, and shows the two models' track records as proof: the same
aggregate figures and latest completed round that the record panels score, taken
from `getForecastRecord()` and `getPredictRecord()` on the server (the
strategist's figures now cover every completed round; only the latest row of
each record is shown, and the full tables stay behind the pass). It is linked from the
header's **Pass** item, the paywall cards on `/strategy` and `/predict`, and
`/unlock`. It renders per request, and if a data source is down it still renders
without the proof.

## Deploying to Vercel

Vercel builds and serves the Next.js app directly: no adapter, no Worker bundle, no `wrangler`.
Pushing to `main` deploys, and no Cloudflare credentials exist in this repository.

1. **Vercel → Add New → Project**, import `derrylln/brewingpaddock`, branch `main`. The framework
   preset is detected as Next.js; build command `npm run build`, install `npm install`, output
   `.next`. Nothing else needs overriding.
2. **Project → Settings → Environment Variables**, ticked for Production **and** Preview:
   - `GEMINI_API_KEY` — turns the written analysis and the papers' FYI follow-up on. Without it the
     site still runs; each panel shows the computed read tagged `model only`, and the FYIs quote the
     papers' own wording.
   - `AI_MODEL` — optional. Leave it unset for `gemini-3.5-flash-lite`.
   - `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` — **Storage → Marketplace → Upstash for
     Redis** (free tier), connected to the project; the integration writes these names, or the
     `KV_REST_API_URL` / `KV_REST_API_TOKEN` pair, both of which are read. This is what makes the
     per-visitor and site-wide counters hold across instances; without it they are per instance.
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` / `OWNER_EMAIL` — the owner door, and
     only useful together. The publishable key is public by design (save it as **Config**, since
     Vercel will not keep it Secret under a `NEXT_PUBLIC_` name), the secret key stays **Secret**, and
     `OWNER_EMAIL` is the one signed-in account that opens the owner sheets. See
     [Owner access](#owner-access). `OWNER_KEY` is no longer read and can be deleted from the
     project.
   - `PASS_PRICE_USD` / `PASS_PRICE_IDR` — optional. The displayed pass price, defaulting to
     `2.99` and `49000`. See [Pricing](#pricing).
   - `STRIPE_SECRET_KEY` / `STRIPE_PRICE_ID` / `STRIPE_WEBHOOK_SECRET` — turns real checkout on.
     The first is a **Secret**; the price id is the monthly USD price created in Stripe; the webhook
     secret comes from the endpoint pointed at `/api/stripe/webhook`. Until all three are set the
     site shows "passes open soon" and takes no money. See [Taking the payment](#taking-the-payment).
3. **Deployments → Redeploy** after adding or changing a variable: Vercel does not inject new values
   into a deployment that already exists.
4. The daily **FIA papers** workflow commits `data/fia-reports.json`, and that push is what triggers
   the rebuild — new readings ship with no manual deploy step. Note this is a *second* copy of the
   key: `GEMINI_API_KEY` as a GitHub repository secret for the workflow, and as a Vercel environment
   variable for the runtime panels. Setting one does not set the other.

`/papers` is a static page over the committed JSON, so it needs no runtime key at all.

Hobby allowances in play: function execution is metered (100 GB-hours a month), the data cache is
part of the deployment, and Upstash's free tier covers 500k commands a month — ample for these
counters.

`wrangler.jsonc` and the `build:worker` / `deploy:worker` scripts are kept for a self-hosted
Cloudflare Workers deploy; Vercel ignores them, and nothing in this README's Vercel path needs them.

The Freebuff preview at `freebuff.page` is a separate deployment with its own secret; publishing
there is unaffected by any of the above.
