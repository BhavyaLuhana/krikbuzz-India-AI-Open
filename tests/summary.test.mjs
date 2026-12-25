import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { buildSummary } from '../dist/summary.js';
import { latestSummaries, saveSummary } from '../dist/summaryStore.js';

function innings({ number = 1, target = null, legalBalls = 30, runs = 32, wickets = 1 } = {}) {
  const battingTeam = number % 2 ? 'Mumbai Waves' : 'Delhi Falcons';
  const bowlingTeam = number % 2 ? 'Delhi Falcons' : 'Mumbai Waves';
  const balls = [];
  let scoreRuns = 0;
  let scoreWickets = 0;
  let legal = 0;
  for (let index = 1; index <= legalBalls; index++) {
    const wicket = index >= 4 && index < 4+wickets;
    const batRuns = wicket ? 0 : index === 2 ? 6 : index === 3 ? 4 : Number(scoreRuns < runs);
    scoreRuns += batRuns;
    scoreWickets += Number(wicket);
    legal++;
    const score = { innings: number, runs: scoreRuns, wickets: scoreWickets, legalBalls: legal,
      overs: `${Math.floor(legal / 6)}.${legal % 6}`, runRate: scoreRuns * 6 / legal,
      battingTeam, bowlingTeam, target };
    balls.push({ type: 'ball', matchId: 'demo', seq: index, innings: number, over: Math.floor((legal - 1) / 6),
      batter: index % 2 ? 'Arjun Mehta' : 'Rohan Patel', bowler: 'Aditya Sharma', batRuns, extras: 0,
      extraType: null, wicket, legal: true, score, recordedAt: Date.now() });
  }
  const last = balls.at(-1);
  assert.equal(last.score.runs, runs);
  return balls;
}

test('completed innings produces a schema-valid Gemini summary with grounded highlights', async () => {
  const balls = innings();
  const summary = await buildSummary(balls, async () => JSON.stringify({ focus: 'batting', highlights: [2, 3, 4] }));
  assert.deepEqual(Object.keys(summary).sort(), ['innings', 'seq', 'team', 'summary', 'source', 'highlights'].sort());
  assert.equal(summary.source, 'gemini');
  assert.equal(summary.innings, 1);
  assert.equal(summary.seq, 30);
  assert.equal(summary.team, 'Mumbai Waves');
  assert.equal(summary.highlights.length, 3);
  assert.deepEqual(summary.highlights.map(item => item.seq), [2, 3, 4]);
  assert.ok(summary.highlights.every(item => typeof item.text === 'string' && item.text.length));
});

test('incomplete innings is not summarized', async () => {
  let called = false;
  assert.equal(await buildSummary(innings({ legalBalls: 29 }), async () => { called = true; return null; }), null);
  assert.equal(called, false);
});

test('invalid JSON falls back to deterministic facts', async () => {
  const summary = await buildSummary(innings(), async () => 'not json');
  assert.equal(summary.source, 'fallback');
  assert.equal(summary.highlights.length, 3);
  assert.ok(summary.summary.includes('32/1'));
});

test('hallucinated or duplicate delivery IDs fall back', async () => {
  for (const answer of [
    JSON.stringify({ focus: 'batting', highlights: [2, 3, 999] }),
    JSON.stringify({ focus: 'batting', highlights: [2, 2, 3] }),
    JSON.stringify({ focus: 'batting', highlights: [2, 3] }),
  ]) {
    assert.equal((await buildSummary(innings(), async () => answer)).source, 'fallback');
  }
});

test('provider outage uses factual fallback', async () => {
  const summary = await buildSummary(innings(), async () => null);
  assert.equal(summary.source, 'fallback');
  assert.equal(summary.highlights.length, 3);
});

test('chase margins, tie, all out and one-ball finishes use actual score facts', async () => {
  const local = async () => null;
  for (const [target,expected] of [[40,/won by 7 runs/],[33,/tie/],[32,/won by 9 wickets/]]) {
    const balls = innings({number:2,target,runs:32,legalBalls:target===32?25:30});
    assert.match((await buildSummary(balls,local)).summary,expected);
  }
  const short = await buildSummary(innings({number:2,target:1,runs:1,legalBalls:1}),local);
  assert.deepEqual(short.highlights.map(h=>h.seq),[1,null,null]);
  const allOut = innings({legalBalls:13,runs:11,wickets:10});
  assert.equal((await buildSummary(allOut,local)).seq,13);
  assert.equal(await buildSummary(allOut.slice(1),local),null);
});

test('summary migration, insert idempotence, and latest two persistence', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(await readFile('db/001.sql', 'utf8'));
  await db.exec(await readFile('db/002.sql', 'utf8'));
  await db.exec(await readFile('db/008.sql', 'utf8'));
  const pool = { query: db.query.bind(db) };
  const make = n => ({ innings: n, seq: n * 30, team: `Team ${n}`, summary: `Team ${n} recap`,
    source: 'fallback', highlights: [{ seq: null, text: 'One' }, { seq: null, text: 'Two' }, { seq: null, text: 'Three' }] });
  assert.equal(await saveSummary(pool, make(1)), true);
  assert.equal(await saveSummary(pool, make(1)), false);
  assert.equal(await saveSummary(pool, make(2)), true);
  assert.equal(await saveSummary(pool, make(3)), true);
  assert.deepEqual((await latestSummaries(pool)).map(summary => summary.innings), [3, 2]);
});
