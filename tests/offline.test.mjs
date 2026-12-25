import test from 'node:test';
import assert from 'node:assert/strict';
import { readCard, saveCard } from '../web/src/offline.mjs';

function memory() {
  const data = new Map();
  return {getItem:key=>data.get(key), setItem:(k,v)=>data.set(k,v)};
}
function sample(count) {
  const balls = Array.from({length:count}, (_,i) => {
    const innings = i < 30 ? 1 : 2;
    const legalBalls = i % 30 + 1;
    const score = {innings, legalBalls, runs:legalBalls, wickets:0, runRate:6,
      battingTeam:'A', bowlingTeam:'B', overs:Math.floor(legalBalls/6)+'.'+legalBalls%6,
      target:innings===1 ? null : 31};
    return {seq:101+i, type:'ball', matchId:'demo', innings, over:Math.floor((legalBalls-1)/6),
      batRuns:1, extras:0, legal:true, wicket:false, batter:'A', bowler:'B', score};
  });
  return {balls, seq:balls.at(-1).seq, score:balls.at(-1).score};
}

test('offline card restores both innings and excludes unrelated state', () => {
  const store = memory();
  const card = sample(34);
  saveCard({...card, token:'private', chat:['private']}, store);
  const {savedAt, ...restored} = readCard(store);
  assert.ok(savedAt > 0);
  assert.deepEqual(restored, card);
  saveCard(sample(10),store);
  assert.equal(readCard(store).seq, card.seq);
});

test('partial, gapped and malformed cards cannot replace the last good one', () => {
  const store = memory();
  saveCard(sample(2), store);
  for (const damage of [c=>c.balls.shift(), c=>c.balls.splice(2,1), c=>c.score.runs++,
    c=>c.balls[1].matchId='other', c=>c.balls[1].commentary={}]) {
    const card = sample(7);
    damage(card);
    assert.equal(saveCard(card, store), null);
  }
  assert.equal(readCard(store).seq, 102);
});

test('storage failures and invalid JSON degrade safely', () => {
  assert.equal(readCard({getItem:()=>'{'}), null);
  assert.equal(readCard({getItem:()=>{throw Error('disabled');}}), null);
  assert.equal(saveCard(sample(2),{setItem:()=>{throw Error('quota');}}), null);
});
