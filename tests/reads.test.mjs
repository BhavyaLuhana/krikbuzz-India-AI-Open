import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchReads } from '../dist/reads.js';

const delivery = (seq, legalBalls) => ({
  seq, innings:1, over:Math.floor((legalBalls-1)/6), legal:true, score:{innings:1,legalBalls,wickets:0,target:null,runs:2}
});

test('50 readers share reads and invalidation separates score, commentary and ranking updates', async () => {
  let calls = 0;
  const reads = new MatchReads({async query() { return {rows:[{seq:++calls,name:'Fan'}]}; }});
  const burst = fn => Promise.all(Array.from({length:50},fn));
  reads.invalidateBall(delivery(1,1));
  await burst(() => reads.snapshot());
  await burst(() => reads.leaderboard());
  assert.equal(calls,2);
  reads.invalidateCommentary();
  await reads.snapshot();
  await reads.leaderboard();
  assert.equal(calls,3);
  reads.invalidateBall(delivery(2,2));
  await reads.snapshot();
  await reads.leaderboard();
  assert.equal(calls,4);
  reads.invalidateBall(delivery(6,6));
  await reads.leaderboard();
  assert.equal(calls,5);
});

test('a pending older scoreboard cannot replace the next committed score', async () => {
  let complete;
  const pending = new Promise(resolve => {complete=resolve;});
  let calls=0;
  const reads = new MatchReads({async query() {
    if (++calls===1) return pending;
    return {rows:[{seq:2}]};
  }});
  const old = reads.snapshot();
  await Promise.resolve();
  reads.invalidateBall(delivery(2,2));
  assert.equal((await reads.snapshot())[0].seq,2);
  complete({rows:[{seq:1}]});
  assert.equal((await old)[0].seq,2);
  assert.equal((await reads.snapshot())[0].seq,2);
  assert.equal(calls,2);
});

test('a failed read can be retried immediately', async () => {
  let calls=0;
  const reads = new MatchReads({async query() {
    if (++calls===1) throw Error('transient');
    return {rows:[]};
  }});
  await assert.rejects(reads.leaderboard(),/transient/);
  assert.deepEqual(await reads.leaderboard(),[]);
});
