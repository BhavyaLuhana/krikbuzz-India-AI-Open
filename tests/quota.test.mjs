import test from 'node:test';
import assert from 'node:assert/strict';
import { GeminiBudget, retryDelay } from '../dist/quota.js';

function setup() {
  let now = 0;
  const budget = new GeminiBudget(
    { rpm: 10, rpd: 100, commentaryRpm: 2, commentaryRpd: 10 },
    () => now,
  );
  return { budget, advance(ms) { now += ms; } };
}

test('ask and moderation share the rolling 60 second RPM limit', () => {
  const { budget, advance } = setup();
  for (let i = 0; i < 5; i++) assert.equal(budget.take('ask'), true);
  for (let i = 0; i < 5; i++) assert.equal(budget.take('moderation'), true);
  assert.equal(budget.take('ask'), false);
  advance(60_000);
  assert.equal(budget.take('moderation'), true);
});

test('all features share the rolling 24 hour RPD limit', () => {
  const { budget, advance } = setup();
  for (let i = 0; i < 10; i++) {
    assert.equal(budget.take('commentary'), true);
    advance(30_000);
  }
  assert.equal(budget.take('commentary'),false);
  advance(60_000);
  for (let i = 0; i < 90; i++) {
    assert.equal(budget.take(i % 2 ? 'ask' : 'moderation'), true);
    advance(6100);
  }
  assert.equal(budget.take('ask'), false);
  advance(24 * 60 * 60 * 1000);
  assert.equal(budget.take('moderation'), true);
});

test('commentary enforces its spacing and reserves interactive RPM and RPD capacity', () => {
  const { budget, advance } = setup();
  assert.equal(budget.take('commentary'), true);
  assert.equal(budget.take('commentary'), false);
  advance(30_000);
  assert.equal(budget.take('commentary'), true);
  advance(30_000);
  assert.equal(budget.take('commentary'), true);
  assert.equal(budget.take('commentary'), false);

  const rpmBudget = setup();
  for (let i = 0; i < 9; i++) assert.equal(rpmBudget.budget.take('ask'), true);
  assert.equal(rpmBudget.budget.take('commentary'), false);
  assert.equal(rpmBudget.budget.take('ask'), true);

  const daily = new GeminiBudget({rpm:10,rpd:3,commentaryRpm:2,commentaryRpd:3},()=>0);
  assert.equal(daily.take('ask'),true);
  assert.equal(daily.take('ask'),true);
  assert.equal(daily.take('commentary'),false);
  assert.equal(daily.take('moderation'),true);
});

test('backoff blocks every feature for the supplied duration, then expires', () => {
  const { budget, advance } = setup();
  budget.backoff(12_345);
  for (const feature of ['ask', 'moderation', 'commentary']) {
    assert.equal(budget.take(feature), false);
  }
  advance(12_344);
  assert.equal(budget.take('ask'), false);
  advance(1);
  assert.equal(budget.take('moderation'), true);
});

test('provider delay uses the longer hint and repeated 429s back off',()=>{
  const data = {error:{details:[{retryDelay:'17.25s'}]}};
  assert.equal(retryDelay('12',data,1),17250);
  assert.equal(retryDelay('Wed, 21 Oct 2015 07:28:00 GMT',null,1,Date.parse('2015-10-21T07:27:00Z')),60000);
  assert.equal(retryDelay(null,null,1),60000);
  assert.equal(retryDelay('2',null,2),120000);
  assert.equal(retryDelay(null,null,12),900000);
});

test('429 suppresses provider calls, preserves chat rejection and recovers on time',async t=>{
  const { generate, moderate, createCommentator } = await import('../dist/ai.js');
  let now = 1800000000000, calls = 0;
  t.mock.method(Date,'now',()=>now);
  process.env.GEMINI_API_KEY = 'mock';
  t.mock.method(globalThis,'fetch',async ()=>{
    calls++;
    if(calls===1) return Response.json({error:{details:[{retryDelay:'8s'}]}},
      {status:429,headers:{'Retry-After':'5'}});
    return Response.json({candidates:[{content:{parts:[{text:'BLOCK'}]}}]});
  });
  assert.equal(await generate('classify',{}),null);
  assert.equal(await moderate('hello'),'unavailable');
  now+=7999;
  assert.equal(await generate('classify',{}),null);
  assert.equal(calls,1);
  now++;
  assert.equal(await moderate('hello'),'block');
  const result = await createCommentator()({seq:1,batter:'A',bowler:'B',batRuns:4,extras:0});
  assert.equal(result.source,'template');
  assert.equal(calls,2);
});

test('background pacing allows two out of 24 balls per minute and leaves chat capacity',()=>{
  const {budget,advance}=setup();
  let accepted=0;
  for(let i=0;i<24;i++){
    if(budget.take('commentary')) accepted++;
    if(i===12) assert.equal(budget.take('moderation'),true);
    advance(2500);
  }
  assert.equal(accepted,2);
});
