# Krikbuzz Live | One delivery history, three proofs

Fans can check which deliveries they missed, why a prediction earned points and which balls support an AI answer. All three views use the same permanent key, `(match_id, seq)`.

## Walkthrough fixture

Start at 32/1 after 3.5 overs, with A on 14 and the next highest on 13. The fourth over has yielded five runs. The fan predicted 0–5 before it started.

| Seq | Delivery | Score | What the fan can verify |
| --- | --- | --- | --- |
| 80 | Last ball before going offline | 32/1 · 3.5 | The client has applied through 80 |
| 81 | Wide | 33/1 · 3.5 | Over total reaches six, prediction stays locked |
| 82 | A hits four | 37/1 · 4.0 | Ten runs in the over, adjacent bucket earns 3 points |
| 83 | Dot to B | 37/1 · 4.1 | Fifth over locked, run rate 8.88 |

Reconnect with `since=80`. Force 82 to commit after socket registration but before reading H, and 83 during replay. Even if both are buffered, the socket must receive **81, 82, 83** exactly once. Show “Caught up · 2 missed balls” for replay through 82. Ask “Who leads this innings?” at 83. The answer “A leads with 18 runs” opens A's scoring deliveries through 83. The wide belongs only to the team. These are expected results for a synthetic fixture.

## Scope and assumptions

Predictions, chat and AI share the committed match stream. One always-live `demo` match runs simulated limited-overs innings. A single free Render web instance owns simulation and WebSocket fan-out initially. PostgreSQL is the source of truth. The target is under one second from ball commit to connected clients, subject to network latency. Free hosting pauses the simulator during idle sleep.

## Components

```mermaid
flowchart LR
  C[React mobile client] -->|HTTP and WebSocket| S[Express and ws on Render]
  S --> D[(Render Postgres)]
  S --> B[Ball simulator]
  B -->|transaction| D
  B -->|after commit| H[Match hub]
  H --> C
  D --> Q[AI jobs worker]
  Q --> G[Gemini]
  Q --> D
  Q -->|commentary event| H
  Q -->|innings summary event| H
  S -->|grounded Ask and moderation| G
```

Serve Vite build from Express for same-origin requests. Use password hashing with Argon2id and signed, expiring JWTs. Verify role from the database for protected admin operations. Signup never accepts a role. Validate request bodies and parameter bounds.

## Data model

Migrations 001–006 store users, matches, balls, predictions and chats. Commentary and source live in the ball payload. A partial index over commentary_pending is the durable queue. The demo event includes batter, bowler, batRuns, extras, extraType, legal, wicket, innings, zero-based over and recordedAt (epoch ms before insert). The match snapshot includes the latest 24 events. The browser loads the current game separately and keeps the contiguous cursor in memory.

| Table | Key fields and constraints |
| --- | --- |
| users | id, unique normalized email, password_hash, name, role |
| matches | id, seq (last committed), next_due_at, score JSONB, striker, non_striker |
| balls | primary key (match_id, seq), payload JSONB containing the immutable event and score after delivery |
| predictions | match_id, innings, over, user_id, bucket, points nullable; unique (match_id,innings,over,user_id) |
| chats | id, match_id, user_id, text, created_at |

The primary key covers replay. For later analytics, index balls by match_id, payload innings and seq, predictions by match and user, and chat by match and creation time. Store player identities consistently. Retain explicit extra and dismissal types.

## Ball ordering and replay

Target a delivery every 2.5 seconds with a three-second maximum gap. Timer and admin simulate action use the same writer. Recheck next_due_at under lock to suppress duplicate ticks during deploy overlap. A transaction locks the match row, allocates its next sequence, inserts the ball and advances state. The same insert queues commentary and the same transaction settles completed predictions. Broadcast only after commit. A single per-match publisher serializes committed events in sequence order.

On WebSocket upgrade validate matchId and nonnegative since. Register the socket in buffering mode before querying the database. Read the committed high-water mark H and fetch since < seq <= H in ascending order. Send replay, discard buffered ball events through H, then drain later buffered events in order. Switch to live delivery atomically with draining on the event loop. Track last sent seq and discard duplicates. If a gap appears, recover from storage before sending later balls. Bound buffers and disconnect slow clients so they can reconnect from their last applied seq. GET /balls uses the same exclusive lower bound. Clients save score and cursor together after applying each contiguous ball. On cold start GET /api/matches includes a score snapshot, recent balls and matching cursor to avoid downloading weeks of history. Explicit since=0 still returns every delivery. Page reads internally against a fixed H. WebSockets reject future cursors with 1008. REST returns an empty array.

Initialize a publication cursor before accepting sockets. The simulator and admin endpoint pass the committed ball directly to the hub. Publish the next sequence immediately and ignore already published sequences. If a sequence is missing, read the committed rows in order from PostgreSQL. While fans are connected, poll every 250 ms for missed notifications or writes during deploy overlap. Recheck each row against the publication cursor because a direct commit can overtake an outstanding query. A crash drops sockets, so clients replay from their own applied cursors. Send heartbeats and reconnect with jittered backoff.

Hold commentary during catch-up and merge by seq after its ball. Include stored commentary on REST reads and replay. Refresh the leaderboard after reconnect.

## Scoreboard and predictions

Derive runs from bat runs plus extras. Wides and no-balls do not increment legal deliveries. Byes and leg byes do. Count only valid dismissals, including the special dismissal rules on illegal deliveries. Overs display uses integer division and remainder by six. Run rate is runs times six divided by legal balls, or zero before the first legal ball.

Use zero-based over numbers and one-based innings. Accept predictions only for the next unstarted over. Lock the match row in the prediction transaction to serialize against the first delivery, including an illegal delivery. Score the completed over using all its runs including extras. Buckets are ordered 0-5, 6-10, 11+. Award 10 for exact, 3 for adjacent, otherwise 0. Update only unscored predictions in the completion transaction. Sum points for the current two-innings game, break ties by user ID and publish a leaderboard event after settlement. Expose the open target in every snapshot and ball. During an over accept picks for the following scheduled over. Between overs keep that target until its first delivery. Void unfinished overs on early innings end. Display index 4 as “Over 5”.

## AI and chat

### G2 innings recap

After broadcasting the delivery that ends an innings, the hub wakes a background worker. The worker compares the match head with the newest saved recap and reads missing innings through the balls_innings index. Startup runs the same check asynchronously. First installation backfills up to two completed innings. A unique key on match and innings prevents duplicate inserts. Only a successful insert emits a summary frame with the terminal ball sequence. Reconnecting clients merge the latest two persisted summaries with live events by innings.

The worker verifies sequence continuity and recomputes runs, wickets and legal balls. For a live audience Gemini picks a supporting fact and three distinct delivery IDs from that innings. The server renders text from recorded facts. Invalid selections, idle matches and unavailable quota use a local ranking of the final ball, wickets and runs. Short chases use aggregate facts for any empty slots. Summary calls have a five-second timeout, a separate circuit breaker and a cap of one per minute and GEMINI_SUMMARY_RPD per rolling day within the shared budget.

Broadcast each committed ball before waking the commentary worker. It reads pending rows in sequence order. When fans are watching and budget allows, Gemini composes a fresh line using an opener, outcome and optional score or milestone derived from that delivery alone. The server enumerates valid combinations and accepts only an exact match. No generated line is reused for a different delivery. Commentary has a four-second deadline and skips requests for deliveries already over five seconds old. During budget limits, cooldown or provider outages the worker can reuse only the indices of verified phrasing, with all facts recalculated from the new delivery. Invalid compositions and idle matches use factual templates. Persist gemini, gemini-cache or template as the source before emitting the separate commentary frame keyed by seq. The conditional update prevents duplicate completion and pending rows survive restart.

Ask supports a bounded set of stored-data questions such as top scorer and current score. Map recognized questions to parameterized queries and calculate statistics in SQL or TypeScript. Gemini returns only an intent from a fixed list. Validate scope, question shape and roster references independently. Reject ambiguous or multi-part requests. The server selects a fixed query, pins it to the innings and committed sequence H, and renders the entire answer. For top scorer group by batter and sum batRuns through H, returning all ties. Return H as seq and the contributing sequences as evidence alongside answer. On provider failure support exact known question patterns or refuse. Refuse unsupported questions. Test fabricated numbers, missing data and prompt injection.

Chat uses a per-user sliding window of five submissions per ten seconds in the initial single process. Reject excess with 429. Check signup names locally. Apply length and normalized abuse filters to chat, then send both name and message for Gemini moderation. Mask locally flagged legacy names on public reads. Fail closed on moderation outages with 503 and do not publish. Return 422 for blocked content. Persist approved messages before broadcasting a separate chat event to the match.

## Scale and failure handling

The first deployment uses one instance to keep ordering and rate limits simple. At 100,000 fans, socket memory, egress and event-loop fan-out become bottlenecks. Beyond the two-hub Redis mode, consider sharding, shared AI budgets and a durable outbox for secondary events. Keep PostgreSQL sequence allocation authoritative and recover missed events from it. Elect a single simulator owner using a database lease. At 500 bytes per ball, 100,000 fans need about 50 MB per delivery before protocol overhead. Serialize once per hub. Prediction bursts will contend on the match row. Move admission to a per-over gate with shared locks for picks and an exclusive lock for closure, then batch settlement outside the delivery transaction. Generate commentary once per ball and cap Ask usage per user. Batch reads, pool connections and isolate AI workers with concurrency limits. Redis delivery alone cannot guarantee replay.

## Delivery plan

| Date | Work and verification |
| --- | --- |
| Dec 23 | Deploy paid skeleton and health endpoint, migrations, auth and roles. Verify public health and login. |
| Dec 24 | Simulator, scoreboard, persistent balls, WebSocket replay. Test extras, reconnect races and 50 clients. |
| Dec 25 | Predictions, leaderboard, chat moderation, commentary and grounded Ask. Test locks, scoring and AI failures. |
| Dec 26 | Responsive UI, accessibility, contract tests, load test on live URL, documentation and submission checks. |

Prioritize M1-M7. Defer Redis, innings highlights and bonuses until mandatory tests pass. Load test records commit-to-receive latency where clocks permit, interarrival latency, sequence gaps and reconnect completeness. Test a connection opened during a ball commit.

## Operational assumptions

Simulation draws each delivery using Node randomInt(1000) inside the locked write transaction and loops two five-over innings per game with increasing innings IDs within demo (1–2, 3–4, …) while preserving increasing match seq. Record innings boundaries. Health checks report process liveness. Monitor database errors, job backlog and socket disconnects separately. See README for measured results. The pre-Phase 1 public test results are in README.md.

## Current player answers

Ask reads the post-delivery striker and non-striker positions with the innings deliveries in one PostgreSQL statement. The simulator and Ask share the same roster lookup. A single, a wicket or an over change can put a different batter on strike. At an over boundary the bowler is the one scheduled for the next delivery. Once an innings ends, no players are described as active.

Individual totals use bat runs only. The recent delivery list includes wides and no-balls, counts extras in each outcome and stops at the start of this innings. The sixes calculation returns every tied leader. Known question patterns bypass Gemini. For other supported phrasings the classifier can suggest a label only, and the server checks it against the question before computing any figures.

## Shared match reads

One process holds the public scoreboard and leaderboard in memory for up to five seconds. Concurrent callers share the same pending database read. A committed delivery or persisted commentary invalidates the scoreboard. Over completion, an innings change or an innings ending invalidates rankings. An invalidated query that completes late retries against the current cache. Rejected queries are evicted. Personal predictions, permissions and replay always use the database. Each additional hub invalidates its own copies on ordered delivery and commentary events.

### Optional Redis scaling

Single-node mode remains the default. In multi-node mode, all nodes use the same PostgreSQL database, `REDIS_URL` and `REDIS_CHANNEL` (default `krikbuzz:demo:v1`). A primary (`HUB_ROLE=primary`) runs simulation and workers. A replica (`HUB_ROLE=replica`) serves the API and hub only. Only one primary is supported; there is no automatic failover.

Redis Pub/Sub carries sequence hints after database commit. It is not the source of truth: nodes catch up in PostgreSQL sequence order, with a 250 ms poll fallback. Chat, commentary and summary events are shared through Redis. During an outage, remote viewers can miss these notifications until a REST refresh. Ball replay remains durable. Leaderboards remain locally derived. Chat rate limiting is shared in PostgreSQL; Gemini budgets remain per process.

Run `docker compose --profile scaling up -d --wait postgres redis` and `npm run test:cluster`. The test uses local PostgreSQL and Redis (default `redis://127.0.0.1:6380`), creates one isolated schema and channel for two temporary Node processes and cleans up afterwards. It splits 50 clients across the two hubs, interrupts Redis connectivity for the replica and checks replay across nodes. No .env changes needed. Render Free cannot scale a single service; deployment changes are not required for the default setup.

## Delivery timing and isolation

The process reserves two PostgreSQL connections for simulation and ordered publication, seven for HTTP and replay, and one for commentary. The ten-connection ceiling applies per process. Public match reads and leaderboard refreshes use the API pool. A provider request never holds the commentary connection. The pools share the same PostgreSQL instance, so locks and database CPU can still affect other workloads.

Every 20 locally published deliveries with viewers, the server logs pool wait, transaction, commit-to-hub, fan-out and commit-to-enqueue times. Each summary reports p50, p95 and p99. The p99 of a 20-sample window is its maximum. A ball taking at least 250 ms from acquisition request through enqueue gets its own log line. Set LOG_BALL_TIMINGS=1 temporarily to correlate every sequence. Enqueue measures local socket work, which can include buffering during replay. The load script separately measures the pre-insert recordedAt timestamp through client receipt with clock uncertainty. Chrome exposes the latest contiguous receive-to-React-effect measure under krikbuzz-receive-to-commit. This excludes network time and does not certify paint completion.

The Gemini features have separate failure counters. Three failures pause that feature for 30 seconds before a single trial. Concurrency limits are five moderation calls, three Ask classifications and one commentary request. Overload or failure preserves local Ask patterns and commentary templates. Chat fails closed. WebSocket frames remain uncompressed. HTTP compression is scoped to public snapshot, history and static responses. API responses are no-store. HTML revalidates and fingerprinted Vite assets are immutable for a year.

The pending-picks index excludes settled and voided predictions. Over settlement checks for one pending pick, computes the over once and updates every bucket in one statement. The free-hit lookup uses the indexed integer innings expression.

## Provider admission and diagnostics

The circuit breaker checks capacity before the shared budget admits a request. A local denial consumes no provider slot and leaves the failure counter unchanged. Commentary has a smaller allowance and cannot claim the final minute or day slot. Exact Ask queries run locally. HTTP 429 respects Retry-After and Gemini retryDelay, with exponential cooldown on repeated responses and 30 extra seconds before resuming background work. Requests are never replayed automatically. Transient commentary timeouts also slow background attempts.

The plain time endpoint is unchanged. GET /api/time?diagnostics=1 adds a bounded history of timing and audience counts without messages, tokens or client identifiers. Match on both sequence and recordedAt. The test calibrates a monotonic client clock against server time before and after the live sample, correlates late arrivals with sampled ping/pong and client timer stalls, and distinguishes local enqueue timing from subsequent delays. Report missing measurements as null.

## Match presentation

React commits the score from the ordered feed before starting delivery effects. Only a consecutive sequence while live can trigger a celebration. The delivery explorer takes a snapshot of the selected innings without touching the replay cursor.

The Red Seam uses a WebGL 2 fragment shader to shade a sphere with procedural stitching, leather and a foil stamp. Rotation runs on demand, stops offscreen and respects reduced motion. Canvas resolution is capped at 840 pixels per side. A locally cached WebP rendering remains interactive in 2D if the graphics context is missing or lost.

## Offline scorecard

The build fingerprints the public shell and worker source together. The service worker installs the shell as a single cache population, keeps the previous worker active while its clients remain open, and removes only older Krikbuzz shell caches on activation. Home navigation tries the network for three seconds before using the cached page. Generated assets are served from the versioned cache. API calls and WebSockets bypass it.

After a live update with complete history, the browser validates the current game's ordered deliveries against cumulative runs, legal balls and wickets. It replaces one localStorage record containing the public score, sequence, deliveries and save time. A stored card is display-only. It cannot advance a WebSocket cursor or supply evidence to Ask. In-memory recovery still uses the last applied sequence. After a full restart the server snapshot establishes the cursor. Invalid or unavailable storage leaves online playback working.

## Wicket push

The browser requests permission only on a fan's action. GET /api/push/config exposes the public VAPID key. POST /api/push/subscribe requires a fan or admin JWT. The browser sends its PushSubscription JSON to subscribe, status and unsubscribe under /api/push. Device status and removal require the matching endpoint and both browser keys, so sign-out does not trap a device. The server accepts only known HTTPS push-service hosts. Subscriptions expire after 15 minutes and expired rows are purged on subscription or wicket processing.

The ordered publisher enqueues committed wickets after socket fan-out. Client replay bypasses the queue. A background task claims subscriptions with a lower delivery sequence using an atomic UPDATE. Each device starts at the current match head. Four concurrent sends use Web Push encryption, VAPID and a short TTL. Permanent 404/410 responses remove the affected subscription. Renewal changes the row ID to protect it from cleanup for a previous send.

This is best-effort delivery. To avoid delaying live scores, the in-memory queue holds at most 12 wickets and discards stale events after 30 seconds. A restart or provider failure may lose a notification. The app does not retry claimed notifications. Match history remains authoritative.

## Voice input and readout

The Ask panel feature-detects standard and prefixed speech recognition separately from speech synthesis. The microphone starts from an explicit action. Interim results update a draft, and stopping allows time for a final result. The hook discards late callbacks from obsolete sessions. Editing, leaving the panel, opening sign-in or hiding the page cancels speech. A request generation check prevents an old response from starting audio after cancellation.

Only explicit submission sends a question to the existing POST /api/matches/demo/ask handler. The backend retains its intent checks, recorded delivery evidence and refusal behavior. Playback uses the returned answer, expanding score notation for pronunciation without recalculating statistics. No application audio storage or separate voice model is involved.

## Ask language and evidence checks

1. The route accepts at most 240 characters. askLanguage.ts normalizes English contractions, whitespace, voice punctuation and polite phrasing. It applies known aliases and corrects at most two additional words when a single insertion, deletion or adjacent swap identifies exactly one cricket term.
2. askIntent.ts matches the whole question against 19 supported intents. For unmatched wording, one topic must fit both a signal and an allowed vocabulary. Only then can Gemini confirm the topic. Missing, mismatched or free-form output causes a refusal. Names, predictions and extra instructions outside this vocabulary are rejected before classification.
3. askAnswers.ts reads the current innings and post-delivery positions from one PostgreSQL statement. It checks sequence continuity and the match head. The selected calculation renders the answer and evidence locally. A chase requires a recorded target. Required rate uses six times runs needed divided by remaining legal balls and is unavailable after play ends.

The provider cannot supply database queries, names or scores. The voice and text paths share this logic. See tests/ask-language.test.mjs and tests/ask-db.test.mjs for adversarial input, outage handling and reproducible innings fixtures.
