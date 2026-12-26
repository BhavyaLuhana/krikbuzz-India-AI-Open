# Krikbuzz Live

A live five-over match between Mumbai Waves and Delhi Falcons. The score, ball feed and innings scorecard update together. Switch innings or filter boundaries and wickets while the match continues.

**Feature status** · Health, authentication, simulator, scorecard, history and WebSocket replay implemented. Pick the next over, compare scores, chat with fans and ask questions about the current innings. [Architecture](ARCHITECTURE.md) · [Decision log](DECISIONS.md)

## Explore the match

Drag or tap the red ball to spin it. With keyboard focus on the ball, use the left and right arrows to rotate it or Home to reset. Fours, sixes and wickets trigger short animations. The system's reduced motion setting turns off automatic motion.

Select any delivery marker in **This over** or **Ball by ball** to explore the innings. Move the slider or use the arrow buttons to review earlier scores. The explorer holds a snapshot while the live feed continues. Close with Escape or the close button. Scrolling past the main score moves it into the header. The bell opens wicket alerts.

## Stack

Express and ws share one Node HTTP server. PostgreSQL stores deliveries and the latest snapshot. Vite builds the React client into web/dist for Express to serve.

## Release gates

The deployed baseline passed two consecutive 50-client tests. The Phase 1 changes below have been checked locally and still need deployment verification. The [four-day plan](ARCHITECTURE.md#delivery-plan) ends before 26 December 2026, 11:59 PM IST. Aim to submit by 9 PM IST.

| Requirement | Evidence needed before marking complete |
| --- | --- |
| M1 · Roles | Signup cannot grant admin. Missing token gets 401 and fan simulation gets 403. |
| M2 · Score | Rebuild from stored balls matches live state across extras, wickets and a demo loop. |
| M3 · Realtime | Pass both live and replay runs below. |
| M4 · Predictions | Race duplicate picks and first-ball wide. Repeat settlement and check points stay unchanged. |
| M5 · Chat | Sixth send in ten seconds gets 429. Abuse gets 422. Neither reaches peers. |
| M6 · AI | Delay Gemini and verify uninterrupted balls. Check tied leaders, invented players and unsupported forecasts. |
| M7 · Mobile | Test phone incognito, keyboard focus, screen-reader score announcements and loading, empty, offline and error states. |

## Local setup

Use Node 24, npm and Docker Desktop with adequate disk space. Run from the repository root in PowerShell.

```powershell
npm.cmd ci
npm.cmd run setup
npm.cmd test
docker compose up -d --wait postgres
npm.cmd run migrate
npm.cmd run seed
node scripts/smoke.mjs
npm.cmd start
```

### Optional multi-node scaling

The default setup remains a single node. Run `docker compose --profile scaling up -d --wait postgres redis` and `npm run test:cluster`. The test uses local PostgreSQL and Redis (default `redis://127.0.0.1:6380`), creates one isolated schema and channel for two temporary Node processes and cleans up afterwards. It splits 50 clients across the two hubs, interrupts Redis connectivity for the replica and checks replay across nodes. No .env changes needed.

For manual two-node mode, first run `npm run build` and `npm run migrate`. Use different ports and the same database, JWT secret, `REDIS_URL` and `REDIS_CHANNEL` on both nodes (`krikbuzz:demo:v1` by default). Set `HUB_ROLE=primary` on the one node that runs simulation and workers; set `HUB_ROLE=replica` on the node that serves the API and hub. Run exactly one primary. There is no automatic failover. Render Free cannot scale a single service, so leave REDIS_URL unset there to keep standalone mode.

Setup creates .env from .env.example with unique random credentials and preserves existing files. Tests compile the project and run against disposable PGlite. For a separate PostgreSQL server, set DATABASE_URL and skip Docker. Run npm run build before migrations if skipping tests. Use npm run dev for watch mode.

Open [the match centre](http://localhost:3000). The simulator resumes from the last committed delivery. In another terminal run `Invoke-RestMethod http://localhost:3000/api/health`. Expect status ok. Health checks process liveness even when PostgreSQL is down. Test login separately.

## Environment

| Variable | Purpose |
| --- | --- |
| DATABASE_URL | PostgreSQL connection string |
| JWT_SECRET | Long random signing secret |
| GEMINI_API_KEY | Server-side Gemini key |
| GEMINI_MODEL | Available Gemini model ID |
| GEMINI_SUMMARY_RPD | Shared daily cap for G2 innings recap requests; default 30 |
| SEED_FAN_PASSWORD | Local/test seed password |
| SEED_ADMIN_PASSWORD | Local/test seed password |
| PORT | Render-provided HTTP port |

Provide secrets through Render environment settings. Ignore .env before the first commit. The checked-in .env.example contains placeholders only. Set GEMINI_API_KEY in .env locally and in the Render web service environment. Restart after editing. GEMINI_MODEL defaults to gemini-3.1-flash-lite. Without a key, supported statistical questions use deterministic matching, commentary uses templates and moderation rejects chat submissions with 503. The API key stays server-side. Sign in or register from the header to predict or chat.

## Test accounts

Local seed identities are `fan@krikbuzz.test` and `admin@krikbuzz.test`, with passwords supplied through the seed variables. Signup always creates fans. Never expose a publicly known admin password on the live deployment.

## API

Health, signup, login, matches, balls, WebSocket and simulation are implemented. Admin simulation appends one delivery immediately. Prediction and chat writes need a bearer token. GET /api/matches/demo/predictions returns your open target and picks. GET /api/matches/demo/chat returns the latest 50 messages. Ask is public. Ball cursors ignore commentary, chat and leaderboard frames. Passwords require 8–128 characters. Tokens expire after 24 hours.

All protected HTTP routes use `Authorization: Bearer <token>`. JSON bodies use the following exact field names.

| Method and path | Body or response |
| --- | --- |
| `GET /api/health` | {"status":"ok"} |
| `POST /api/auth/signup` | {email,password,name} → {token,user} |
| `POST /api/auth/login` | {email,password} → {token,user} |
| `GET /api/matches` | Match list |
| `GET /api/matches/:id/balls?since=<seq>` | {"balls":[...]} strictly after seq |
| `GET /api/matches/demo/summaries` | {"summaries":[Summary,...]} latest two completed innings, descending |
| `WS /ws?matchId=<id>&since=<seq>` | {"type":"ball","seq":1,...} |
| WebSocket summary event | {"type":"summary","seq":30,"summary":Summary} |
| `POST /api/matches/:id/predictions` | {innings,over,bucket} |
| `GET /api/matches/:id/leaderboard` | Ranked prediction scores |
| `POST /api/matches/:id/chat` | {text} |
| `POST /api/matches/:id/ask` | {question} → {"answer":"..."} |
| `POST /api/matches/:id/simulate` | Admin only |

Buckets are `0-5`, `6-10`, `11+`. Chat and prediction submission require authentication. The demo match ID is `demo`.

### G2 · AI innings recap

Open **AI innings recap** above the live feed. The latest two completed innings each show the final score, a supporting statistic, the target or match result, and three highlights. The source badge identifies Gemini selections and local fallback recaps.

Keep the match open until 30 legal balls, ten wickets or a successful chase. Expand the panel and compare its highlights with the deliveries. Refresh to confirm the same recap returns from PostgreSQL. The public summaries endpoint lists the newest innings first. Each highlight includes a delivery sequence, or a null sequence for an aggregate fact when a chase ends in fewer than three deliveries.

Gemini selects a supporting fact and three delivery IDs. The server checks the selection and builds the text from stored scores. With no viewers, invalid output or unavailable quota, a local ranking selects the highlights. Recaps share the global Gemini budget and allow one request per minute and 30 per rolling day by default.

## Deployment

[Render service](https://krikbuzz-india-ai-open.onrender.com) · The deployed baseline includes the resilience changes. Use the existing manually configured Free Node service with a blank root, build `npm ci --include=dev && npm run build`, start `npm run migrate && npm run seed && npm start`, and health check `/api/health`. Keep the same database and seed credentials across deploys. No pre-deploy command is needed. The simulator pauses during sleep and resumes on wake without inventing deliveries.

[Render supports long-lived WebSockets](https://render.com/docs/websocket). Use wss on the public URL. [Free instances](https://render.com/docs/free) have idle sleep for web services and a 30-day database lifetime.

Follow the [database continuity guide](DATABASE-CONTINUITY.md) before Render Postgres expires. With viewers, the worker samples Gemini under a shared request budget. Every delivery receives a checked line from current facts. The stored source is gemini, gemini-cache for a reused composition pattern, or template for a local fallback. Check [Gemini quotas](https://ai.google.dev/gemini-api/docs/rate-limits) for moderation and Ask.

Run the local server in one terminal and the load script in another. The final argument is deliveries per client. Only run against the public service after deploying the matching revision.

```powershell
npm.cmd run test:load -- http://localhost:3000 100
npm.cmd run test:load -- https://krikbuzz-india-ai-open.onrender.com 100
```

## Day 3 local verification

17 automated tests passed. Ten competing submissions for one pick accepted exactly one. With fallback commentary, 50 sockets received 5,000 events with no gaps or duplicates and 17.5 ms maximum latency. A shorter rerun with Gemini enabled received 500 deliveries at 9.5 ms maximum. Both reconnect checks passed. A browser login, prediction, top-scorer query and moderated chat between two browser sessions were exercised locally. A provider outage returns 503 for chat. See the subsequent Render runs below.

## Day 2 deployed results

50 clients on Render received 100 consecutive balls (13–112) each. All 5,000 matched REST, with zero gaps or duplicates. Median 80 ms, p95 118 ms, p99 232 ms, max 420 ms. Estimated clock uncertainty ±44 ms. Ten clients recovered 114–116 and continued with 117. This was an awake instance. Cold starts remain a risk.

## Day 2 local results

- Production build and 12 automated tests passed. Run `node scripts/race.mjs` against local PostgreSQL after building to test concurrent writers in a disposable schema.
- Fifty WebSockets received deliveries 2–101. All 5,000 payloads matched REST in order with zero gaps or duplicates. Local latency from the server's pre-insert timestamp to receipt was 6.5 ms median, 9.5 ms p95, 12.5 ms p99 and 15.5 ms maximum (clock estimate ±0.5 ms). The longest delivery interval was 2.674 seconds.
- Ten reconnecting clients recovered 103–105 and continued with 106. No gaps or duplicate frames.
- Headless Chrome checked 320, 375 and 1280 px widths, an offline interval, filtering and innings navigation. A later fresh browser session verified public mobile replay. Physical device checks remain open.
- The existing public service returned 404 for /api/matches before the Day 2 push. The results above apply only to localhost.

## Verification and AI usage

The suite covers the required routes, scoring, bucket boundaries and the chat sliding window. Run these two checks against the public URL.

1. Connect 50 clients at the same current cursor. Once all are ready, capture 100 consecutive live balls. Compare each stream with REST over the same range. Require 5,000 unique client–ball pairs, zero gaps, duplicates or inversions and **every arrival under 1,000 ms**. Log p50/p95/p99/max. Use a server timestamp just before commit and estimate clock offset via repeated timed HTTP requests with server timestamps. Include uncertainty from round-trip time and rerun borderline measurements.
2. Disconnect ten clients for at least three balls. Reconnect with each last applied seq while simulation continues. Compare every recovered sequence against REST. Replay frames are excluded from live latency. Repeat with delayed AI and verify only ball frames count. See the [worked example](ARCHITECTURE.md#walkthrough-fixture).

Day 1 passed all five isolated HTTP tests. A separate disposable PostgreSQL 17 instance passed two migration and seed cycles, health, both logins and role checks. Docker Compose configuration passed validation. Docker Postgres 17 Alpine also passed the local smoke check. See the Day 2 deployment results above. Sol implemented API and database code. Luna drafted scaffolding, seeds and tests. Astra proposed the design, Luna drafted the docs and Codex reviewed the failure cases. See [DECISIONS.md](DECISIONS.md) for overrides and outstanding human checks.

## Day 4 local verification

Ask Krikbuzz about the batting pair, striker, individual scores, bowler, last six deliveries or most sixes. The eight suggested questions work without a provider key. You can also type questions about run rate, wickets, boundaries, the last ball, chase target or extras. Answers cover the live innings only. Expand the supporting deliveries and compare their sequence numbers against the ball history.

The production build and 24 tests passed. Headless Chrome exercised all eight suggestions and opened the evidence disclosure with Enter at widths of 320, 390 and 1366 pixels. The local run used PGlite. The keyboard toggle enabled polite score announcements. A physical phone and speech output still need verification.

## Render checks before the Day 4 push

Both runs matched REST across 50 clients and 100 consecutive deliveries each. Both **failed the one-second latency requirement**. No sequence gaps or duplicates occurred.

| Sequences | Median | p95 | p99 | Maximum | Clock uncertainty |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1684–1783 | 101 ms | 386 ms | 982 ms | 9248 ms | ±65 ms |
| 1804–1903 | 97 ms | 312 ms | 562 ms | 4533 ms | ±66 ms |

The second run flagged 41 of 5,000 arrivals across 26 clients and 35 sequences including clock uncertainty. The longest recorded delivery interval was 2733 ms. Ten clients recovered 1905–1907 and continued with 1908 in order. After deployment, rerun the same test from an independent network and compare late sequences with Render logs for slow broadcasts. The cause is still open.

## Single-instance performance check

All 29 tests passed. An accelerated localhost run with PGlite, forced deliveries every 180 ms and no commentary worker delivered 100 balls to each of 50 sockets. All 5,000 matched REST in order. Median 2.5 ms, p95 4.5 ms, p99 5.5 ms and maximum 8.5 ms with clock uncertainty ±0.5 ms. Ten clients replayed 102–104 and received 105 live. See the subsequent Render results below.

## Render baseline and local resilience checks

| Build and environment | Samples | Median | p95 | p99 | Max | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Day 4 public bundle after the cache and direct-publish push | 5,000 | 82.5 ms | 117.5 ms | 172.5 ms | 238.5 ms | Pass |
| Local resilience build, PGlite, 180 ms forced deliveries | 5,000 | 2.5 ms | 4.5 ms | 5.5 ms | 6.5 ms | Pass |

Each run used 50 clients and 100 deliveries, matched REST in order and recovered ten disconnected clients. On Render the live range was 2499–2598 and replay covered 2600–2603. The longest recorded interval was 2722 ms. Clock uncertainty was ±51.5 ms. The earlier failures remain relevant. This single pass does not establish their cause.

The local build passed 34 automated tests. Migration 006 applied twice. Docker was offline, so the accelerated test used a single embedded database and omitted the commentary worker. It did not exercise independent production pools. Headless Chrome confirmed the browser timing entry. The subsequent public run is recorded below.

### Render verification

Compare the actual web and database regions and use the internal database URL for matching Render regions and workspace. The blueprint requests Singapore for the web service. Leave the existing build and start commands in place. Look for Applied db/006.sql and Krikbuzz listening in logs. With viewers, look for Broadcast timings every 20 live deliveries. LOG_BALL_TIMINGS=1 is optional for troubleshooting. Keep database URLs and API keys private.

```powershell
npm.cmd run test:load -- https://krikbuzz-india-ai-open.onrender.com 100
```

## Mandatory audit follow-up

The entrant reported 5,000 live arrivals for sequences 4897–4996, median 68.5 ms, p95 138.5 ms, p99 226.5 ms and maximum 245.5 ms with ±56.5 ms clock uncertainty. No gaps, duplicates or late arrivals. Ten returning clients recovered through 5001. This result predates the following changes.

- M1 and M5 now reject locally abusive display names and moderate name and chat together. Historical names that match the local filter appear as Cricket Fan. Rate limits remain process-local.
- M2 and M4 now draw deliveries independently of public sequence numbers. Only persisted outcomes drive replay.
- M6 generates per-delivery commentary from verified fragments. The stored source distinguishes fresh Gemini output, reused style and local fallback.
- M7 preserves edits during chat submission and offers a keyboard-accessible retry on initial failure.

The local production build passed 37 tests. A 360 px Chrome check verified manual retry and chat draft retention. With an artificial 700 ms provider delay and accelerated 180 ms simulation, 50 sockets received all 5,000 deliveries in order, maximum 7.5 ms, and ten reconnects passed. This checks isolation on PGlite. Retest the deployed service and physical phone before submission.

**AI usage log.** Astra reviewed replay and grounding, replaced predictable simulation and checked integration. Sol implemented display-name protection and UI recovery. Luna drafted moderation regression tests. Review corrected a mock that intercepted localhost requests and updated the leaderboard fixture to include a real display name. See [decisions](DECISIONS.md) for earlier changes and limitations.

## Gemini request limits

The following optional settings are local traffic limits. Compare them with the [AI Studio limits for your model and project](https://aistudio.google.com/rate-limit) and reduce them where needed. Other applications may share the same quota. Any limit set to zero disables calls under that limit.

| Variable | Default | Scope |
| --- | ---: | --- |
| GEMINI_RPM | 10 | All provider requests in a rolling minute |
| GEMINI_RPD | 200 | All provider requests in a rolling 24 hours |
| GEMINI_COMMENTARY_RPM | 2 | Background commentary, spaced by at least 30 seconds by default |
| GEMINI_COMMENTARY_RPD | 50 | Background commentary in a rolling 24 hours |

At normal match speed the default background cap reduces 24 potential calls a minute to two. After 50 background requests the worker uses the last verified style or a factual template until capacity returns. Counters reset on process restart and do not track other instances or token limits. A 429 pauses provider access across all features and logs the retry delay. Exact Ask patterns still work. Chat returns 503 when moderation cannot run and never publishes unchecked messages.

## Reading the latency report

Run the same 50-client command after deploying both the server and script changes. The strict one-second threshold includes clock uncertainty. The report includes every flagged sequence and the worst arrival. The original REST comparison and ten-client reconnect check still run.

- matchedBroadcasts should normally be 100 for a 100-delivery test on one instance. The diagnostic buffer covers only the last 256 locally timed live broadcasts.
- recordedToEnqueueMs covers the pre-insert timestamp through the end of the socket send loop. commitToEnqueueMs covers the part after commit.
- estimatedAfterEnqueueMs compares the slowest arrival with the end of that loop. It includes proxy, transport, client scheduling and clock error. A small negative value is possible because earlier sockets can receive before the loop finishes.
- spreadMs compares first and last arrival for the same sequence. late counts affected clients for that ball.
- overlappingPingMs samples WebSocket round trips from three sockets. localPauseMs indicates a delayed 50 ms timer on the load generator. A null means no matching measurement. Neither metric proves a root cause.
- Check clockStable before interpreting results. An inconsistent final clock calibration fails the run. Missing diagnostic data never changes the arrival threshold.

In the previous Render run, 52 out of 5,000 arrivals exceeded the safe limit across sequences 6463, 6529 and 6531. Replay passed. The cause remains open. The new local PGlite run with an 800 ms mock provider and 180 ms simulation matched all 100 broadcast records and 5,000 arrivals, maximum 16.93 ms, with no gaps or duplicates. All ten reconnects passed. This build still needs a Render test.

## Resilience check

Run `npm run test:resilience -- http://localhost:3000 20` against a running server. It connects 50 clients, interrupts 10, and checks that they recover missed balls using `since` while simulation continues. Recovery is reported separately from the strict `test:load` criteria above. Reconnects use equal jitter from half to the full exponential delay, capped at 30 seconds. The server drops silent connections after two unanswered pings spaced 20 seconds apart. Search Render logs for WebSocket closed and the probe ID from the test. Code 1006 means no close frame was received. It cannot identify the cause by itself.

Both load commands allow up to 90 seconds for the initial GET /api/health to return a JSON status of "ok". Startup time is reported separately and excluded from the test clock. Later HTTP requests have a 10-second limit including body reads and are never retried. Timeout messages identify the endpoint, elapsed time and request limit. The strict live delivery limit remains below one second.

## Install and verify the offline scorecard

Run `npm run build` and serve the production build with `npm start` on localhost or HTTPS. The build generates `web/dist/sw.js` using the current Vite filenames. Use a regular browser profile and open the match online first. Wait for “Scorecard available offline” in the footer. Use Install Krikbuzz when offered or the browser's install or Add to Home Screen action.

1. Let a match enter its second innings. Close the tab, switch off the network and reopen the home page.
2. Check the offline label and saved time. Switch innings and compare the batting, bowling, runs by over and ball feed with the last online view.
3. Reconnect. The open page resumes via its existing sequence cursor. A fresh launch fetches a new snapshot and current match history before resuming live play.

Only one public game is retained. Clearing site storage, eviction, or blocking storage can remove the saved scorecard. No predictions, chat or Ask requests are queued offline.

## Wicket push alerts

Use a single VAPID pair for the life of the deployment. Run `npm run push:keys` locally once. It appends missing credentials to the ignored .env file and leaves an existing pair alone. Configure VAPID_SUBJECT (public HTTPS contact URL or mailto address), VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on the server. Never expose the private key in Vite variables or commit .env. Missing or mismatched settings disable push without interrupting the match.

Build, run migrations including db/007.sql, and start the app. On HTTPS or localhost, use a regular browser profile. After upgrading from the offline-only app, close all tabs and installed windows, then reopen. On iPhone or iPad open the installed Home Screen app. Sign in, open the header bell, turn on Wicket alerts and allow notifications. Move the tab into the background and wait for a wicket. Compare the batter, score and overs with the delivery feed. Tap the alert to return to the match. Switch off to remove this device, including after signing out.

An opt-in lasts 15 minutes on this device. The match loops, so another window requires a new opt-in. Up to five active devices per fan are supported. Delivery depends on the server running the simulator, browser push support, connectivity, and OS settings. A sleeping server produces no new wickets.

## Voice Ask Krikbuzz

Open Ask Krikbuzz over HTTPS or localhost. Choose English (India), English (US) or English (UK). Press **Start voice input**, allow microphone access and ask “Who is on strike?” Wait for recognition to end or select **Stop listening**. Edit the transcript and press the send arrow or Enter. Typing during recognition takes over the draft. Questions are limited to 240 characters.

Use **Read aloud** on an answer or opt into **Auto-read answers** before submitting. The installed voices determine the accent. If either speech feature is unavailable, typed questions and written answers still work. Browser speech services may process audio remotely and require connectivity. Krikbuzz receives the submitted text only. No new environment settings or API keys are required.

## Asking about the live innings

Typing and dictating use the same Ask endpoint. It understands 19 question types about the current innings. Try “Who is at the other end?”, “Which team is batting?”, “How many runs this over?”, “How fast are they scoring?” or “How many balls are left?”. During a live chase, try “What is the required run rate?”. The over total includes extras. The balls remaining count uses only legal deliveries.

Common questions and minor spelling mistakes work without a Gemini call. Other supported phrasings can use Gemini for classification. Questions about the future, previous matches, unknown players, unsupported statistics and combined topics can receive a refusal. Ask one statistic at a time. Each response includes the delivery sequence for its snapshot and supporting delivery numbers.
