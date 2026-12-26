# AI usage disclosure

Krikbuzz is my solo India AI Open entry. I used Codex for design review, implementation, debugging, test generation and documentation. I chose the product direction, configured the deployment and ran checks against the live service. The [decision log](DECISIONS.md) records development milestones and earlier proposals.

## Where AI helped

| Tool | Work and reason |
| --- | --- |
| Astra and Codex | Designed the transaction and reconnect sequence, reviewed race conditions and constrained the model's role in scoring. Integrated the workers, Redis relay, diagnostics and interactive WebGL ball. |
| Sol | Worked on database access, authentication, API routes, prediction and chat flows, and React components. During G1, Sol reached a usage limit after partial database work. Codex reviewed the migration and completed integration. |
| Luna | Drafted scaffolding, seed logic, tests, load scripts and documentation. These drafts gave us repeatable checks for edge cases and setup instructions to compare with the code. |
| Image generation | Explored several visual directions. I rejected the bright stadium treatment because it competed with the score and chose an ivory layout with a draggable red ball. The interactive ball is rendered in code. |

## What changed after review

- **Database access.** An initial suggestion used Prisma. The implementation uses explicit SQL so the match lock, sequence range and prediction conflict handling can be inspected together.
- **Grounded answers.** I tested a spoken question, edited it and inspected the browser request after a refusal. The submitted phrase contained “currenly batting”. The revised matcher accepts narrowly defined spelling variants. Unsupported questions still require a refusal. [Language tests](tests/ask-language.test.mjs) and [database tests](tests/ask-db.test.mjs) check both cases.
- **Latency.** One public run had 52 late arrivals. Server timings alone could not explain end-to-end delays. The test now records clock uncertainty, ping delays, local pauses and broadcast timings. In the later [public run](README.md#verification), 5,000 arrivals had a 354.5 ms maximum. All ten interrupted connections recovered in the separate resilience test.
- **Test quality.** Review caught a mock that intercepted localhost requests and a test that relied on JSON field order. The corrected suite passed 100 tests locally. A separate [two-process test](scripts/cluster.mjs) interrupted the replica's Redis connection, exercised replay across hubs and checked shared chat admission.

## Runtime AI and limits

Gemini helps moderate chat, select commentary phrasing, confirm some Ask intents and select recap highlights. The server owns the score and validates selections. The app also uses browser speech APIs for optional dictation and readout. A browser may process audio remotely.

The [architecture guide](ARCHITECTURE.md#how-ai-stays-grounded) describes what happens when a provider fails. A commentary line for every ball does not mean a new model request for every ball. The public service runs one instance. Multi-instance evidence comes from local testing.