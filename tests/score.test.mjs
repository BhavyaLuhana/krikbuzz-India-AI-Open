import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreBall } from '../dist/engine.js';

const initial = () => ({
  innings: 1, runs: 0, wickets: 0, legalBalls: 0, overs: '0.0',
  runRate: 0, battingTeam: 'Mumbai Waves', bowlingTeam: 'Delhi Falcons', target: null
});
const ball = (overrides = {}) => ({
  batRuns: 0, extras: 0, extraType: null, wicket: false, ...overrides
});
const apply = (score, delivery) => scoreBall(score, delivery);

test('ordinary runs and wickets count legal balls', () => {
  let score = apply(initial(), ball({ batRuns: 4 }));
  assert.equal(score.runs, 4);
  assert.equal(score.legalBalls, 1);
  assert.equal(score.overs, '0.1');
  assert.equal(score.runRate, 24);
  score = apply(score, ball({ wicket: true }));
  assert.equal(score.wickets, 1);
  assert.equal(score.legalBalls, 2);
  assert.equal(score.runRate, 12);
});

test('wides and no-balls add runs without advancing the over', () => {
  let score = apply(initial(), ball({ extras: 2, extraType: 'wide' }));
  assert.equal(score.runs, 2);
  assert.equal(score.legalBalls, 0);
  assert.equal(score.overs, '0.0');
  assert.equal(score.runRate, 0);
  score = apply(score, ball({ batRuns: 4, extras: 1, extraType: 'no-ball' }));
  assert.equal(score.runs, 7);
  assert.equal(score.legalBalls, 0);
});

for (const extraType of ['bye', 'leg-bye']) {
  test(extraType + ' advances the legal ball count', () => {
    const score = apply(initial(), ball({ extras: 3, extraType }));
    assert.equal(score.runs, 3);
    assert.equal(score.legalBalls, 1);
    assert.equal(score.overs, '0.1');
  });
}

test('overs roll over after six legal balls', () => {
  let score = initial();
  for (let i = 0; i < 6; i++) score = apply(score, ball({ batRuns: 1 }));
  assert.equal(score.runs, 6);
  assert.equal(score.legalBalls, 6);
  assert.equal(score.overs, '1.0');
  assert.equal(score.runRate, 6);
  score = apply(score, ball({ extras: 1, extraType: 'wide' }));
  assert.equal(score.overs, '1.0');
  assert.equal(score.runs, 7);
});

test('all simulator draws respect free hits and extras', async () => {
  const {deliveryForRoll} = await import('../dist/engine.js');
  const outcomes = new Set();
  for (let draw=0;draw<1000;draw++) {
    const normal = deliveryForRoll(draw,false);
    outcomes.add(normal.wicket?'wicket':normal.extraType ?? normal.batRuns);
    assert.equal(deliveryForRoll(draw,true).wicket,false);
    if (normal.extraType) assert.equal(normal.wicket,false);
  }
  for (const outcome of ['wicket','wide','no-ball','bye','leg-bye',0,1,2,3,4,6]) assert.ok(outcomes.has(outcome));
});
