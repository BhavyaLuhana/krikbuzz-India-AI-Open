# Krikbuzz Live decision log

## 23 Dec 2026 · Design review

Proposals only. No runtime results yet.

| Decision | Why | How to challenge it |
|---|---|---|
| One Node service, one PostgreSQL database | A single writer and one local socket registry fit the 50-client target. Deployments disconnect sockets. | Restart after commit and before broadcast. Reconnect with the old cursor and check the missing delivery arrives once. |
| Use pg with explicit SQL | Astra suggested Prisma. Direct SQL makes the shared match row lock and replay range visible in the walkthrough. | Race two identical predictions against a first-ball wide. At most one can succeed, and none after the wide commits. |
| Keep innings IDs increasing across demo loops | Resetting IDs reuses prediction keys and lets stale tabs bet on a new match. | Leave a tab offline through a loop. Verify the old prediction is rejected and sequence numbers continue. |
| Limit the model to choosing a supported question type | A plausible number can still be wrong. The server can trace each answer to a fixed query at a known delivery. | Seed tied scorers, extras and a fake player. Check exact answers and refusals. |
| Pay for always-on compute and persistent Postgres | The judging window exceeds the free database lifetime. | Check billing, service health and database growth through 31 Jan 2027. |

### AI involvement

Astra proposed the replay boundary, guardrails and schedule. Luna was assigned the documentation drafts. Codex reviewed the race cases, hosting constraints and cost of continuous commentary. The entrant's own review and test evidence are pending.

For each build step record the date, AI suggestion, human decision, reproduction, fix, test result and commit reference. Keep failed runs alongside the passing rerun.

## Day 1 · API and authentication

Sol implemented Express, SQL migration and auth. Luna drafted the setup files, seed and HTTP tests. Codex integrated them, added a setup script and Render blueprint, and verified the following.

- The isolated database ran out of memory in the sandbox. Outside it the first run passed 4/5. The wrong-password fixture was shorter than the minimum, so validation returned 400. Split malformed input from valid-length bad credentials (401). Added a concurrent duplicate signup and role revocation check. Clean install, build and 5/5 tests passed.
- Docker Compose validated but the Windows system drive filled during the PostgreSQL download. Stopped Docker and ran a disposable PostgreSQL 17 server on a separate drive. Migration and seeding passed twice. The smoke script verified health, both seeded logins and fan 403 versus admin 501. The temporary database was removed. No simulator exists yet.
- The JWT identifies a user. The database supplies the current role on each protected request, so revocation works without waiting for token expiry.
- At this stage deployment and phone checks were pending. Later public results appear in README.md.

## Day 2 · Scoring and delivery

Sol implemented the transaction, snapshot, routes and React scoreboard. Luna drafted scoring tests, load tooling and documentation. Astra integrated the components and designed the ordered publisher and replay tests.

- One match row lock serializes automatic ticks and manual deliveries. Automatic ticks recheck the due time after acquiring it. Only a committed row advances the broadcast cursor.
- During integration the route wrapped the snapshot array twice. Return the query result directly. The HTTP contract test now reads the first match by index.
- A controlled replay test blocks the history read, publishes an overlapping 82 and a new 83, then deliberately skips the wake for 84. The expected stream is 81 through 84 once each.
- The local PostgreSQL image had a damaged entrypoint. Switching to postgres:17-alpine recovered the empty volume. Docker and both account logins passed locally.
- Budget changed the hosting choice to Render Free. The service can sleep, the simulator pauses during sleep and a free Render database has a shorter lifetime than the required judging window. Public load and mobile verification remain open.

## Day 3 · Fan interactions and AI

- Astra defined the transaction and event ordering, constrained AI output and integrated the modules. Sol built the prediction and chat routes, authentication controls, stadium artwork and community UI. Luna drafted the lifecycle and scoring tests.
- Prediction writes and deliveries contend on the same match row. The actual latest delivery determines the next over, even when the first delivery is a wide. A unique key prevents duplicate submissions. Settlement runs in the ball transaction. Unfinished picks are voided.
- The previous load test compared every JSON property. Commentary may arrive after the ball. Compare immutable delivery fields only, preserving every sequence and scoring check.
- Store pending commentary on the ball itself. The indexed queue survives restarts without a separate broker. A conditional update wins publication once. A failed provider produces a labeled factual template.
- Render Day 2 passed 5,000 live deliveries with maximum estimated latency 420 ms. Re-run after Day 3 is deployed.

## Day 4

- Astra shared player selection between the engine and Ask to avoid reporting the previous batter after a change of strike. Directly supported questions skip the provider to conserve quota for chat and commentary.
- Sol expanded question discovery and keyboard access to evidence. The fan leaderboard explains its reset so fans can distinguish prediction points from the cricket score.
- Luna drafted endpoint tests. Review corrected the mock player positions to use numeric roster indices and added checks against the next simulated ball, including a separate wicket fixture at an over boundary.
- Both public runs met ordering requirements but exceeded the latency limit. The original assertion prevented replay testing after a latency failure. Keep the threshold unchanged and assert it after replay. Log server delays of at least 500 ms up to socket enqueue, including sequence and client count. The measurement ends before network delivery.

## Performance follow-up

Astra implemented direct post-commit broadcasts with gap recovery. Sol added shared match reads and endpoint wiring. Luna added WebSocket race tests. Cache tests check concurrent reads, invalidation during a query and recovery after failure. The initial fixture omitted the over number needed to detect settlement. Correcting the fixture preserved the real scoring rule. Keep one instance until there is evidence that server capacity limits delivery. Later public runs passed, although the original latency spikes remain unexplained.

## Resilience and delivery measurements

Astra handled resource isolation, latency instrumentation, Gemini failure handling, SQL and integration. Sol added selective HTTP compression and cache policy. Luna drafted regression tests. Keep the ten-connection ceiling while protecting simulation from read bursts. Keep the same strict live threshold across runs. A disposable PostgreSQL EXPLAIN ANALYZE on 10,000 predictions used predictions_pending_over. Test production using the actual service and database in the same region when available. No infrastructure migration was made.

## Phase 1 mandatory audit follow-up

- Reproduced the name loophole locally. The same phrase returned 422 in message text and was broadcast when used as a display name. Sol added signup checks, chat and auth masking, draft revision tracking and connection recovery. Astra wired leaderboard masking. Luna added abuse and rate-limit tests.
- Replaced the public sequence hash with a private random draw. No prediction request can supply the draw. Stored balls remain authoritative through restart and replay.
- A production sample showed 141 cached wording choices in 148 older deliveries. Astra replaced that cache with per-ball composition checked against a finite set of current-ball facts. An actual Gemini request returned a valid four and score. The higher request rate can consume shared quota. A template fallback never turns into an AI claim.
- The first regression run exposed two test fixture issues. Scope the provider mock to Gemini, keep localhost HTTP intact and give leaderboard fixtures a name. All 37 tests then passed. The slow-provider stress test and keyboard retry checks are documented in README.md.
- The entrant confirmed both Render resources use Singapore and the internal URL. The [continuity runbook](DATABASE-CONTINUITY.md) covers the January expiry risk. The read-only check ran against a disposable database. No hosted data was moved.

## Quota pressure and late WebSocket arrivals

The per-delivery approach produced repeated timeouts and 429s. Astra added shared rolling limits, background pacing, safe reuse of validated style and per-sequence client diagnostics. Sol exposed recent server measurements. Luna drafted quota tests. Review corrected the simulated clock progression and confirmed interactive work could consume the last request. The suite passed 46 tests, including a simulated 429, an invalid score, and a late client fixture. The live threshold stays under one second for every arrival. Three delayed sequences in the prior deployment need fresh production measurements to distinguish client stalls from server and transport delays.
