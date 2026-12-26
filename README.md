# Krikbuzz Live

[Open the live match](https://krikbuzz-india-ai-open.onrender.com/) · [Health](https://krikbuzz-india-ai-open.onrender.com/api/health) · [Match JSON](https://krikbuzz-india-ai-open.onrender.com/api/matches) · [Architecture](ARCHITECTURE.md) · [AI disclosure](AI_USAGE.md)

Krikbuzz runs a simulated five-over cricket match between Mumbai Waves and Delhi Falcons. Every delivery has a permanent sequence number. That same number lets a reconnecting fan catch up, a reviewer check a prediction and a reader trace a match answer to its evidence.

**India AI Open · Solo entry by Bhavya Luhana**

React and Vite · Node.js and TypeScript · Express and WebSockets · PostgreSQL · Gemini · Optional Redis

## My contribution

I designed the Krikbuzz architecture and used it to implement the low-latency delivery path, also implemented the system design to reduce the latencies from 5000ms to 354.5ms on render's free tier subscription. The server commits each ball to PostgreSQL, broadcasts it over WebSockets and then starts background work such as AI commentary. Fans can see the score without waiting for Gemini.

I chose the product direction, configured the Render deployment and tested the live app. I ran the 50-client load and reconnect checks, compared slow deliveries with server logs, and verified offline scores and wicket notifications in my browser. When the first stadium mockup made the score hard to read, I chose the quieter ivory layout with a draggable cricket ball.

Codex generated substantial portions of the code, tests and documentation. My [decision and verification notes](AI_USAGE.md#my-decisions-and-verification) explain what I changed after testing and where the AI tools contributed.

## Try it in two minutes

1. Open the match without signing in. A sleeping free service can take a moment to wake. Watch the score advance roughly every 2.5 seconds. A wide changes the score without advancing the legal ball count.
2. Drag the red ball, or focus it and use the arrow keys. Home resets its orientation. Select a delivery in **This over** to scrub through an innings while the live match continues.
3. Open **Ask Krikbuzz** and ask “Who is the top scorer?” Inspect the evidence, then ask “Who will win tomorrow?” to see the refusal. Where supported, dictate a question, edit the transcript and use **Read aloud**.
4. Create a fan account to predict the next over or post in chat. Check the leaderboard after six legal balls. Open **AI innings recap** when the innings ends.
5. To test offline mode, wait for **Scorecard available offline**, disconnect and reload. Reconnect to resume live play. For push alerts, sign in and use the header bell on a supported device.

## Feature status

| Area | What works and how to check it |
| --- | --- |
| M1 · Roles | Signup creates a fan. Protected requests check the current database role. Only an admin can simulate a delivery. |
| M2 · Match | PostgreSQL retains deliveries, scores and batting positions. Two innings make a game. The sequence continues across games. |
| M3 · Realtime | Clients replay missed deliveries in order before switching to live updates. See [test results](#verification). |
| M4 · Predictions | One pick per user per over. Earn 10 points for an exact bucket, 3 for an adjacent bucket and 0 otherwise. Incomplete overs are void. |
| M5 · Fan chat | Five attempts per user per ten seconds. Rejected content returns 422. If moderation is unavailable, posting returns 503. |
| M6 · Commentary and Ask | Commentary runs asynchronously. Gemini calls are sampled within quota. Cached phrasing or templates cover remaining deliveries. Ask computes statistics from recorded data and refuses unsupported questions. |
| M7 · Interface | Responsive layouts, keyboard controls, optional score announcements, reduced motion and a 2D fallback for the WebGL ball. |
| G1 · Redis | Two Node processes verified locally. The public Render service runs one instance. |
| G2 · Recaps | Latest two completed innings, three highlights each. The source badge distinguishes Gemini selection from local fallback. |
| Extras | Installable offline scorecard, 15-minute wicket notifications and voice Ask. Browser support and permissions vary. |

## Run locally

Use Node.js 24, npm and Docker Compose v2. Start Docker Desktop first. Run these commands from the repository root in PowerShell. On macOS or Linux use `npm` in place of `npm.cmd`.

```powershell
npm.cmd ci
npm.cmd run setup
docker compose up -d --wait postgres
npm.cmd test
npm.cmd run migrate
npm.cmd run seed
node scripts/smoke.mjs
npm.cmd start
```

Open [localhost:3000](http://localhost:3000/). The test command builds the server, frontend and offline worker. If you skip the tests, run `npm.cmd run build` before migration. For a separate PostgreSQL database, set `DATABASE_URL` and skip Compose. The default Compose mapping is `127.0.0.1:5433` to container port `5432`. If startup reports a refused connection, check `docker compose ps -a` and wait for a healthy database.

### Test logins

Setup generates random passwords in the ignored local `.env` from [the example](.env.example). It preserves existing files. After seeding, use the password stored beside the corresponding variable. The smoke script checks both logins and role enforcement without printing credentials.

| Role | Email | Local password source |
| --- | --- | --- |
| Fan | `fan@krikbuzz.test` | `SEED_FAN_PASSWORD` |
| Admin | `admin@krikbuzz.test` | `SEED_ADMIN_PASSWORD` |

Use distinct non-placeholder passwords of 8–128 characters. Reseeding verifies the existing hashes and roles. Changing an environment value alone does not rotate a stored password. Hosted reviewers can create a fan account. Admin credentials stay private.

### Configuration

| Variables | Purpose |
| --- | --- |
| `DATABASE_URL`, `POSTGRES_PASSWORD` | PostgreSQL connection and local Compose password. Keep credentials consistent with the initialized volume. |
| `JWT_SECRET`, `PORT` | Use a random signing secret of at least 32 bytes. Local HTTP defaults to 3000. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Server-side provider settings. Without a key, known Ask intents and local commentary and recaps work. Chat moderation cannot approve new posts. |
| `GEMINI_RPM`, `GEMINI_RPD` | Shared per-process limits, default 10 per minute and 200 per rolling day. |
| `GEMINI_COMMENTARY_RPM`, `GEMINI_COMMENTARY_RPD`, `GEMINI_SUMMARY_RPD` | Default limits of 2, 50 and 30 respectively. These also count against the shared limits. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Generate a stable pair with `npm.cmd run push:keys`. Configure the server privately. Use HTTPS or localhost. |
| `REDIS_URL`, `REDIS_CHANNEL`, `HUB_ROLE` | Optional multi-instance mode, described below. Leave the URL empty for standalone use. |

## API

Use `demo` for `:id`. Predictions, leaderboard, chat, Ask and summaries are mounted only for this match. Send JSON bodies and `Authorization: Bearer <token>` for protected operations. Tokens expire after 24 hours.

| Method and route | Access and contract |
| --- | --- |
| `GET /api/health` | Public process liveness, `{"status":"ok"}` |
| `POST /api/auth/signup` | `{email,password,name}` → `{token,user}` |
| `POST /api/auth/login` | `{email,password}` → `{token,user}` |
| `GET /api/matches` | Public array with score, latest sequence and recent deliveries |
| `GET /api/matches/:id/balls?since=<seq>` | Public `{balls:[...]}` strictly after the cursor, through a captured high-water mark |
| `WS /ws?matchId=demo&since=<seq>` | Public replay followed by live frames. Advance the cursor only for `type: "ball"`. |
| `GET /api/matches/:id/predictions` | Signed in. Returns the open target and personal picks. |
| `POST /api/matches/:id/predictions` | Signed in. Send `{innings,over,bucket}` using the returned target and `0-5`, `6-10` or `11+`. |
| `GET /api/matches/:id/leaderboard` | Public current-game standings |
| `GET /api/matches/:id/chat` | Public recent messages |
| `POST /api/matches/:id/chat` | Signed in. Send `{text}`. |
| `POST /api/matches/:id/ask` | Public `{question}` → `{answer,seq,evidence}` |
| `POST /api/matches/:id/simulate` | Admin only. Immediately commits one delivery. |
| `GET /api/matches/demo/summaries` | Public latest two recaps, newest first |
| `GET /api/push/config` | Public VAPID key or null |
| `POST /api/push/subscribe` | Signed in. Register the browser subscription. |
| `POST /api/push/status` and `POST /api/push/unsubscribe` | Require the matching browser subscription, including endpoint and keys. |
| `GET /api/time` | Public server clock |
| `GET /api/time?diagnostics=1` | Server clock and recent broadcast timings |

Innings IDs start at 1 and keep increasing. API over indices run from 0 to 4. Use the target from the server. The first delivery locks its over, including a wide or no-ball. Locked or duplicate picks return 409.

## Verification

**Public single-instance run · before G1** — 50 clients × 100 deliveries, sequences 14085–14184. All 5,000 arrivals matched in order, with zero gaps, duplicates or arrivals at or above one second.

| Median | p95 | p99 | Maximum | Start clock uncertainty |
| ---: | ---: | ---: | ---: | ---: |
| 81.5 ms | 172.6 ms | 207.9 ms | 354.5 ms | ±48.1 ms |

The separate resilience run interrupted 10 of 50 clients. All 10 recovered with 10 retries and a reported catch-up time of 1,224 ms. Sequences 14200–14219 had zero gaps or duplicates. Recovery time includes reconnecting and differs from live delivery latency.

Earlier runs did miss the deadline. In sequences 6442–6541, 52 arrivals exceeded the limit, with a 3,031.5 ms maximum. The latest pass is a measurement, not a guarantee. The script estimates clock offset and measures from the server timestamp just before insertion to client receipt. It reports startup separately.

```powershell
$base = "https://krikbuzz-india-ai-open.onrender.com"
npm.cmd run test:load -- $base 100
npm.cmd run test:resilience -- $base 20
```

**Local checks** — 100 automated tests passed. Chrome checks covered 16 viewport widths from 320 to 1440 px, keyboard interaction, reduced motion, signup, predictions, voice controls with simulated speech, offline reload and the WebGL fallback. Viewport checks do not establish physical-device compatibility.

### Optional two-instance test

```powershell
docker compose --profile scaling up -d --wait postgres redis
npm.cmd run test:cluster
```

The [cluster test](scripts/cluster.mjs) uses local PostgreSQL and Redis at `redis://127.0.0.1:6380` by default. It creates one temporary schema and channel shared by two Node processes. With 25 clients per hub initially, it verified ordered delivery, Redis interruption and resubscription, reconnecting to the other hub, commentary, summaries and a shared chat limit. It checks correctness, not the public one-second latency target.

To run manually, build and migrate first. Give both processes the same database, JWT secret, Redis URL and channel (default `krikbuzz:demo:v1`). Set different ports, one `HUB_ROLE=primary` and one `HUB_ROLE=replica`. Only the primary runs the simulator and background workers. There is no automatic primary failover.

## Deployment and availability

Render uses the repository root, `npm ci --include=dev && npm run build`, then `npm run migrate && npm run seed && npm start`. Health path is `/api/health`. The web service and database use Singapore and the internal database URL. No Redis setting is required for the public deployment.

The free web service can sleep. The simulator resumes on wake without backfilling imaginary deliveries. Free PostgreSQL has a limited lifetime. **Availability through 31 January 2027 remains unverified.** See the [database continuity guide](DATABASE-CONTINUITY.md).

## AI usage log

Codex assisted with replay design, implementation, testing and documentation. The project uses explicit SQL for match locking and deterministic calculations for statistics. Verification included real WebSocket clients, database races, provider failure tests and manual voice and offline checks. The [AI usage disclosure](AI_USAGE.md) records the division of work, rejected suggestions and remaining limits. The [decision log](DECISIONS.md) preserves earlier development notes.
