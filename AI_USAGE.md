# AI usage disclosure

Krikbuzz is my solo India AI Open entry. I used Codex extensively for architecture, coding, debugging, automated tests and documentation. I made the product and hosting decisions, managed the Git commits and deployments, and tested the public application. The [decision log](DECISIONS.md) preserves earlier proposals.

## My decisions and verification

| Decision | What I did and why |
| --- | --- |
| Low-latency architecture | I prioritized delivery in under one second and worked on the design and implementation. I proposed caching and keeping the database close to the server. Codex wrote the code for the optimizations. I configured the deployment and measured end-to-end latency across 50 simultaneous connections. |
| Hosting | I chose the free Render setup to stay within budget. I configured the web service and PostgreSQL in Singapore and confirmed the service uses the internal database URL. I kept Redis scaling as a local demonstration. |
| Reliability | I ran the load and reconnect commands against the public URL. When a run missed the one-second target, I shared the timing logs and asked for better diagnostics. I reran the tests after deployment. |
| Gemini quota | I checked the provider dashboard after chat moderation failures. It showed 20 requests against a 15-per-minute limit. I added the request budget settings locally and on Render. |
| Visual design | I rejected the neon stadium concept because the background competed with the score. I chose the ivory Red Seam direction and asked for a ball users could interact with. |
| Browser checks | I switched DevTools to offline mode and confirmed the saved scorecard still opened. I also checked the missing push public key, configured VAPID and confirmed wicket notifications arrived. |

## Where AI helped

| Tool | Work and reason |
| --- | --- |
| Astra and Codex | Designed the transaction and reconnect sequence, reviewed race conditions and constrained the model's role in scoring. Integrated the workers, Redis relay, diagnostics and interactive WebGL ball. |
| Sol | Worked on database access, authentication, API routes, prediction and chat flows, and React components. During G1, Sol reached a usage limit after partial database work. Codex reviewed the migration and completed integration. |
| Luna | Drafted scaffolding, seed logic, tests, load scripts and documentation. These drafts gave us repeatable checks for edge cases and setup instructions to compare with the code. |
| Image generation | Explored several visual directions. The final interactive ball uses a WebGL shader and a locally rendered fallback. |

## What changed after review

- **Database access.** An initial suggestion used Prisma. The implementation uses explicit SQL so the match lock, sequence range and prediction conflict handling can be inspected together.
- **Grounded answers.** I tested a spoken question, edited it and inspected the browser request after a refusal. The submitted phrase contained “currenly batting”. I shared the request and response screenshots. Codex revised the matcher to accept narrowly defined spelling variants. Unsupported questions still require a refusal. [Language tests](tests/ask-language.test.mjs) and [database tests](tests/ask-db.test.mjs) check both cases.
- **Latency.** One public run had 52 late arrivals. Server timings alone could not explain end-to-end delays. The test now records clock uncertainty, ping delays, local pauses and broadcast timings. In the later [public run](README.md#verification), 5,000 arrivals had a 354.5 ms maximum. All ten interrupted connections recovered in the separate resilience test.
- **Test quality.** Review caught a mock that intercepted localhost requests and a test that relied on JSON field order. Codex ran the corrected suite locally and all 100 tests passed. A separate [two-process test](scripts/cluster.mjs) interrupted the replica's Redis connection, exercised replay across hubs and checked shared chat admission.

## Runtime AI and limits

Gemini helps moderate chat, select commentary phrasing, confirm some Ask intents and select recap highlights. The server owns the score and validates selections. The app also uses browser speech APIs for optional dictation and readout. A browser may process audio remotely.

The [architecture guide](ARCHITECTURE.md#how-ai-stays-grounded) describes what happens when a provider fails. A commentary line for every ball does not mean a new model request for every ball. The public service runs one instance. Multi-instance evidence comes from local testing.