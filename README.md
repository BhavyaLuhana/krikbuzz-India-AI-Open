# Krikbuzz Live

A mobile-first live cricket match centre with reliable ball replay, predictions, moderated chat and grounded AI.

**Day 1** · Health, signup, login and role checks implemented. Verified with PostgreSQL 17. Public deployment pending. [Architecture](ARCHITECTURE.md) and [decision log](DECISIONS.md).

## Stack

Node.js + TypeScript, Express, ws, PostgreSQL (pg), React + Vite, Gemini. One paid Render web service serves the API, WebSockets and built client. Paid Render Postgres stores durable state.

## Release gates

M1 passes isolated API tests. M2–M7 remain planned. Start with public `GET /api/health` on 23 December. The [four-day plan](ARCHITECTURE.md#delivery-plan) ends before 26 December 2026, 11:59 PM IST. Aim to submit by 9 PM IST.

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

Setup creates .env from .env.example with unique random credentials and preserves existing files. Tests compile the project and run against disposable PGlite. For a separate PostgreSQL server, set DATABASE_URL and skip Docker. Run npm run build before migrations if skipping tests. Use npm run dev for watch mode.

In another terminal run `Invoke-RestMethod http://localhost:3000/api/health`. Expect status ok. Health checks process liveness even when PostgreSQL is down. Test login separately.

## Environment

| Variable | Purpose |
| --- | --- |
| DATABASE_URL | PostgreSQL connection string |
| JWT_SECRET | Long random signing secret |
| GEMINI_API_KEY | Server-side Gemini key |
| GEMINI_MODEL | Available Gemini model ID |
| SEED_FAN_PASSWORD | Local/test seed password |
| SEED_ADMIN_PASSWORD | Local/test seed password |
| PORT | Render-provided HTTP port |

Provide secrets through Render environment settings. Ignore .env before the first commit. The checked-in .env.example contains placeholders only. Gemini configuration is deferred.

## Test accounts

Local seed identities are `fan@krikbuzz.test` and `admin@krikbuzz.test`, with passwords supplied through the seed variables. Signup always creates fans. Never expose a publicly known admin password on the live deployment.

## API

Only health, signup and login are complete. Simulation enforces 401 for missing or invalid tokens and 403 for fans. Authorized admins receive 501 until Day 2. Other routes below describe the target contract. Passwords require 8–128 characters. Tokens expire after 24 hours.

All protected HTTP routes use `Authorization: Bearer <token>`. JSON bodies use the following exact field names.

| Method and path | Body or response |
| --- | --- |
| `GET /api/health` | {"status":"ok"} |
| `POST /api/auth/signup` | {email,password,name} → {token,user} |
| `POST /api/auth/login` | {email,password} → {token,user} |
| `GET /api/matches` | Match list |
| `GET /api/matches/:id/balls?since=<seq>` | {"balls":[...]} strictly after seq |
| `WS /ws?matchId=<id>&since=<seq>` | {"type":"ball","seq":1,...} |
| `POST /api/matches/:id/predictions` | {innings,over,bucket} |
| `GET /api/matches/:id/leaderboard` | Ranked prediction scores |
| `POST /api/matches/:id/chat` | {text} |
| `POST /api/matches/:id/ask` | {question} → {"answer":"..."} |
| `POST /api/matches/:id/simulate` | Admin only |

Buckets are `0-5`, `6-10`, `11+`. Chat and prediction submission require authentication. The demo match ID is `demo`.

## Deployment

After pushing the repository, create a paid Render Postgres database in Singapore. Connect render.yaml as a Render Blueprint and supply the internal DATABASE_URL. The blueprint requests a paid Starter service, generates JWT and seed secrets and runs migration and seed before deployment. Set the database URL, signing secret and Gemini credentials in the service environment. Build the client and server, run migrations before serving traffic, and start the server on PORT. Configure /api/health as the health check. Keep paid services active through 31 January 2027. Verify the public URL in a phone incognito window and run the 50-client load test against it.

[Render supports long-lived WebSockets](https://render.com/docs/websocket). Use wss on the public URL. [Free instances](https://render.com/docs/free) have idle sleep for web services and a 30-day database lifetime.

Prepare a GitHub repository, Render billing and a Gemini key. At 2.5 seconds per delivery, continuous commentary alone needs 24 requests/minute and 34,560/day. Check [Gemini quotas](https://ai.google.dev/gemini-api/docs/rate-limits) and cost before enabling the loop. Reserve capacity for moderation and Ask.

Live URL and public repository URL are pending.

## Verification and AI usage

Run contract tests for every row above and unit tests for score, bucket boundaries and the sliding window. Run these two checks against the public URL.

1. Connect 50 clients at the same current cursor. Once all are ready, capture 100 consecutive live balls. Compare each stream with REST over the same range. Require 5,000 unique client–ball pairs, zero gaps, duplicates or inversions and **every arrival under 1,000 ms**. Log p50/p95/p99/max. Use a server timestamp just before commit and estimate clock offset via repeated timed HTTP requests with server timestamps. Include uncertainty from round-trip time and rerun borderline measurements.
2. Disconnect ten clients for five balls. Reconnect with each last applied seq while simulation continues. Compare every recovered sequence against REST. Report catch-up duration separately. Repeat with delayed AI and verify only ball frames count. See the [worked example](ARCHITECTURE.md#walkthrough-fixture).

Day 1 passed all five isolated HTTP tests. A separate disposable PostgreSQL 17 instance passed two migration and seed cycles, health, both logins and role checks. Docker Compose configuration passed validation. Container startup remains unverified. No public load measurements yet. Sol implemented API and database code. Luna drafted scaffolding, seeds and tests. Astra proposed the design, Luna drafted the docs and Codex reviewed the failure cases. See [DECISIONS.md](DECISIONS.md) for overrides and outstanding human checks.
