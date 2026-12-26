# Krikbuzz architecture

[Run and verify](README.md) · [AI usage](AI_USAGE.md) · [Decision history](DECISIONS.md)

**The central invariant** is that a fan sees a delivery only after PostgreSQL has committed it. A delivery is identified by `(match_id, seq)`. The public match ID stays `demo` even when a new game starts. A reconnect cursor, a stored score and the evidence for an answer all refer to the same ordered history.

## System boundaries

```mermaid
flowchart LR
  Fan[React client] -->|REST| API[Express API]
  Fan -->|WebSocket with cursor| Hub[Ordered hub]
  Tick[Simulator] --> Writer[advance]
  API -->|admin simulation| Writer
  Writer -->|one transaction| DB[(PostgreSQL)]
  API -->|auth, picks, chat and reads| DB
  Writer -->|after commit| Hub
  DB -->|replay and gap repair| Hub
  Hub -->|ball frames| Fan
  Hub -->|after fan-out| Jobs[Background workers]
  Jobs -->|commentary and recaps| AI[Gemini]
  API -->|moderation and restricted intent| AI
  Jobs -->|save before emitting| DB
  Jobs -->|secondary events| Hub
  Jobs -->|wickets| Push[Web Push]
```

The deployed configuration runs Express, the WebSocket hub and the simulator in one Node process. Express serves the built React client from the same origin. A new process reads the database head before listening. After startup, `/api/health` checks liveness only. A changing sequence on `/api/matches` checks the delivery path.

## One delivery, one transaction

1. [The engine](src/engine.ts) locks the demo row with `SELECT … FOR UPDATE`. An automatic tick checks the due time under the lock. An authorized simulation skips the timing check but shares the lock.
2. Derive the striker, partner and bowler, draw the outcome and compute the post-delivery score. Allocate the next sequence from the locked match row. Insert the ball and settle any completed over.
3. Update the score, batting positions and next due time, then commit. A rollback leaves the old sequence available for the next attempt. A wide or no-ball still has its own sequence.
4. The hub invalidates affected reads and broadcasts the next contiguous ball. If another commit arrived first, the hub reads the missing prefix from PostgreSQL. It checks the cursor again after each asynchronous read.
5. Only after publication do the workers receive a wake-up. Gemini, notification delivery and leaderboard reads cannot hold the scoring transaction open.

The simulator aims for 2.5 seconds between deliveries. It pauses while the host sleeps. On restart it resumes from stored state and never invents deliveries for elapsed wall time.

## How reconnects stay ordered

[The hub](src/hub.ts) registers the socket **before** reading the high-water mark. Each socket has a last-sent cursor and a temporary queue. The browser reconnects with the last sequence it actually applied.

```mermaid
sequenceDiagram
  participant C as Fan
  participant H as Hub
  participant P as PostgreSQL
  C->>H: Connect with since=80
  H->>H: Register fan in pending mode
  P-->>H: Commit notification for 82
  H->>P: Read committed head
  P-->>H: Head is 82
  H->>P: Read 80 < seq <= 82
  P-->>H: Live notification for 83 while reading
  H->>H: Buffer 83
  P-->>H: Return 81 and 82 in order
  H-->>C: Ball 81, then ball 82
  H->>H: Skip buffered 82, drain 83, switch to live
  H-->>C: Ball 83
```

This is an illustrative race. A commit can appear both in the snapshot and in the pending queue. Frames at or below the cursor are discarded. Draining the queue and switching to live mode are synchronous. If the process dies after commit but before fan-out, polling or a later reconnect retrieves the committed row.

- **Bounded memory.** Replay reads up to 256 rows per query. Each socket buffers up to 512 pending balls and 256 secondary events. A gap or excessive socket backlog closes that connection so it can replay. A client ahead of the database head receives close code 1008.
- **Continuous recovery.** A 250 ms poll checks for missed commits when viewers are connected, or continuously in cluster mode. Heartbeats detect silent peers. The [browser](web/src/useMatch.jsx) buffers out-of-order frames and requests missing history before advancing past a gap.
- **Separate event types.** Only ball frames advance the cursor. Commentary and recaps can wait behind their associated delivery. Chat and standings do not consume sequence numbers. A REST history request also captures a fixed upper bound and streams all pages in one JSON response.

See [overlapping replay tests](tests/replay.test.mjs) and [resilience tests](tests/resilience.test.mjs). The guarantee is ordered application with cursor-based deduplication. A reconnect may retransmit data the client had not acknowledged locally.

## Scoring and predictions

One game spans two consecutive innings. Odd innings set the target at runs plus one. Even innings chase it. An innings ends at 30 legal balls, ten wickets or a successful chase. Run rate is six times total runs divided by legal balls, with zero before the first legal ball. Byes and leg-byes are legal. Wides and no-balls add extras without advancing the legal ball count.

**Worked example.** At 32/1 after 3.5 overs the fourth over has yielded five. A wide makes it 33/1, still 3.5. A four then makes it 37/1 at 4.0, completing a ten-run over. A fan who picked `0-5` earns three points because `6-10` is adjacent. The batter earns four runs. The wide belongs to the team.

[Prediction admission](src/predictions.ts) takes the same match lock as the writer and recalculates the open target from the latest delivery. Even a first-ball wide closes that over. The unique pick key rejects duplicates. Both stale and duplicate picks return 409. The sixth legal ball settles pending picks exactly once using all runs including extras. Any remaining picks for an ended innings are void. The leaderboard sums settled points for the current pair of innings, with user ID as a stable tiebreaker.

## PostgreSQL data model

[SQL migrations 001–009](db/) define these records. Explicit SQL keeps transaction boundaries and replay predicates visible.

| Relation | Key and purpose |
| --- | --- |
| `users` | UUID primary key, unique lowercase email, display name, Argon2id hash and role |
| `matches` | Match ID, last committed sequence, next due time, score JSONB and crease positions |
| `balls` | Composite key `(match_id, seq)`. JSONB stores delivery facts and resulting score. Commentary and source are added later. |
| `predictions` | Unique `(match_id, innings, over, user_id)`. Bucket, nullable points and void flag |
| `chats` | UUID, match, user, approved text and creation time |
| `wicket_subscriptions` | Unique endpoint, unique user and slot pair, device keys, expiry and last claimed wicket sequence |
| `innings_summaries` | Primary key `(match_id, innings)`. Terminal sequence and verified recap payload |
| `chat_admissions` | One row per active user in cluster mode, up to five timestamps and an expiry |

The ball key supports ordered range reads. An innings expression index supports scoped reads. A partial pending-commentary index avoids rescanning old deliveries. The match snapshot includes the newest 24 events. Full game history loads separately.

## How AI stays grounded

| Feature | Model authority | Validation and failure behavior |
| --- | --- | --- |
| [Ask](src/askIntent.ts) | Confirm one permitted intent when exact local matching cannot resolve the wording. | Normalize speech and typing variants. Match against 19 intents, allowing at most two unambiguous single-edit spelling corrections. Reject ambiguous or unsupported requests. Accept only the expected label. A [fixed calculation](src/askAnswers.ts) checks a consistent innings snapshot and returns the answer, sequence and evidence. |
| [Commentary](src/ai.ts) | Compose one line from the current delivery's permitted fragments. | Accept only a complete valid combination. On quota pressure, reuse validated style indices with new facts or use a template. The source is `gemini`, `gemini-cache` or `template`. |
| [Recap](src/summary.ts) | Choose a supporting fact and three distinct delivery IDs. | Recompute totals and check every ID against the innings. Reject malformed selections. A local ranking supplies highlights during outages. Very short chases use aggregate facts with null sequence IDs to fill remaining slots. |
| [Chat](src/chat.ts) | Classify the name and message for moderation. | Apply rate and local safety checks first. Only approved messages are stored and emitted. A blocked message gets 422, a sixth attempt gets 429 and unavailable moderation gets 503. |

For a top-scorer question, only bat runs count and ties are preserved. For “Who is batting?” the engine uses the committed post-ball positions because a single or a wicket can change the striker. A request for a future winner has no supporting facts and returns a refusal with empty evidence. The model never supplies executable SQL or the numeric answer.

The commentary queue survives restart via `commentary_pending`. Recaps resume from the latest saved innings, initially backfilling up to two. Workers persist results before emitting events. An idle match uses local fallbacks. Separate circuit breakers, bounded provider timeouts and a shared process budget protect interactive requests. A provider 429 triggers cooldown. Limits reset with the process and cannot account for other applications using the same provider project.

## Two hubs with Redis

```mermaid
flowchart LR
  A[25 clients] <--> P[Primary API and hub]
  B[25 clients] <--> R[Replica API and hub]
  P <-->|ordered reads and writes| D[(Shared PostgreSQL)]
  R <-->|ordered reads and writes| D
  P <-->|hints and events| K[(Redis Pub/Sub)]
  R <-->|hints and events| K
```

This diagram shows the starting distribution in the [local cluster test](scripts/cluster.mjs). Without `REDIS_URL`, Node starts in standalone mode. In cluster mode use the same database, JWT secret and Redis channel. Assign exactly one primary to own simulation, commentary, summaries and push. A replica also serves API writes, including authenticated admin simulation. The roles are configured manually. A failed primary needs manual replacement.

[The relay](src/relay.ts) publishes a sequence hint after commit. Subscribers ignore their own origin and wake their ordered PostgreSQL reader. Redis cannot directly advance a ball cursor. A separate subscriber connection resubscribes after interruption. Presence messages let the primary account for viewers on other hubs. Each node derives standings locally and invalidates its own caches.

During Redis downtime, polling still carries deliveries. Remote chat, commentary and recap notifications can be missed until a REST refresh. Cluster chat admission serializes on the user row, so changing nodes does not double the allowance. Gemini budgets remain per process.

## Client, security and delivery costs

- **Authentication.** Signup assigns the fan role. A signed JWT identifies the user for 24 hours. Protected requests reload the current role from PostgreSQL. The browser stores the session locally. The server keeps provider keys and private push keys out of the browser bundle.
- **Rendering.** The Red Seam shader renders a sphere on demand, with an 840 px resolution cap. Reduced motion disables automatic celebrations. The delivery explorer freezes the selected innings locally while live play continues.
- **Offline.** A versioned service worker precaches the public shell, fonts, icons and WebP fallback. API traffic bypasses it. One validated public game is saved locally. A saved card never seeds the live cursor. Offline chat and picks are not queued.
- **Voice and push.** Browser speech recognition produces an editable draft. Only submitted text goes to Ask. Browser speech services may process audio remotely. Push requires explicit permission and lasts 15 minutes per device, with up to five devices per fan. Claiming a sequence before sending limits duplicates but can lose an alert if sending fails.
- **Capacity.** Each Node process budgets seven database connections for API and replay, two for live work and one for background work. Snapshot and standings reads share in-flight requests with a five-second cache ceiling and event-driven invalidation. Personal reads and replay go to PostgreSQL.
- **Observability.** Pool wait, transaction duration, commit-to-hub and fan-out timings isolate server costs. Socket enqueue time excludes network delivery. The [load probe](scripts/load.mjs) estimates clock offset and measures receipt at the client. See [measured results](README.md#verification).

## What breaks first at 100,000 fans?

At an illustrative 500 bytes per event, 100,000 recipients require about **50 MB per delivery** before protocol overhead. At 2.5 seconds per ball that averages 20 MB/s, but meeting a one-second deadline requires sending the burst much faster. Socket buffers, CPU time in the send loop and egress are the first suspects. A reconnect storm then puts pressure on database replay.

Next steps would be to measure per-hub queue depth and tail latency, distribute sockets across more hubs, cache immutable replay ranges and bound reconnect concurrency. The shared match lock can also serialize a burst of picks near an over boundary. Separate per-over admission locks would need a race test against the first delivery. Primary election and global AI budgets are additional work. The current tests demonstrate 50 clients, not 100,000.
