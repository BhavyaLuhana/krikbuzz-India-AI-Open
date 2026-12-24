import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCommentator, moderate, phrases } from '../dist/ai.js';
import { startCommentary } from '../dist/commentary.js';
import { setTimeout as sleep } from 'node:timers/promises';

const ball = {seq:10, batter:'A',bowler:'B',batRuns:4,extras:0,extraType:null,wicket:false};
const rendered = b => phrases(b).openers[0]+phrases(b).outcomes[0];
const response = text => Response.json({candidates:[{content:{parts:[{text}]}}]});
test('Gemini adapter validates verdicts and rejects invented commentary', async t => {
  let now = 1_800_000_000_000;
  t.mock.method(Date,'now',()=>now);
  process.env.GEMINI_API_KEY = 'mock';
  let output = 'ALLOW';
  t.mock.method(globalThis,'fetch',async () => response(output));
  assert.equal(await moderate('What a shot'), 'allow');
  output = 'BLOCK';
  assert.equal(await moderate('abuse'), 'block');
  output = 'I think this is fine';
  assert.equal(await moderate('anything'), 'unavailable');
  output = 'A reached 999 runs!';
  const fallback = await createCommentator()(ball);
  assert.equal(fallback.source,'template');
  assert(!fallback.text.includes('999'));
  now+=31_000;
  output = rendered(ball);
  const describe = createCommentator();
  assert.deepEqual(await describe(ball),{source:'gemini',text:output});
  const another = {...ball,seq:11,batter:'Someone else'};
  const cached = await describe(another);
  assert.equal(cached.source,'gemini-cache');
  assert.ok(cached.text.includes(another.batter));
  now+=31_000;
  const stale = await describe(another);
  assert.equal(stale.source,'template');
  assert.match(stale.text,/Someone else/);
  now+=31_000;
  output = rendered(another);
  assert.deepEqual(await describe(another),{source:'gemini',text:output});
});

test('commentary worker stores before publishing and never emits a ball frame', async t => {
  process.env.GEMINI_API_KEY = 'mock';
  t.mock.method(Date,'now',()=>1_800_001_000_000);
  let resolve;
  const delayed = new Promise(done => {resolve = done});
  t.mock.method(globalThis,'fetch',() => delayed);
  let stored = false;
  const pool = {async query(sql,params) {
    if (sql.startsWith('SELECT')) return {rows:stored ? [] : [{payload:ball}]};
    assert.equal(params[0],10);
    assert.equal(params[1].commentary,rendered(ball));
    stored = true;
    return {rowCount:1};
  }};
  const events = [];
  const worker = startCommentary(pool, frame => events.push({stored,frame}));
  t.after(()=>worker.stop());
  worker.wake();
  worker.wake();
  await sleep(10);
  assert.deepEqual(events,[]);
  resolve(response(rendered(ball)));
  await sleep(30);
  assert.deepEqual(events,[{stored:true,frame:{type:'commentary',seq:10,text:rendered(ball),source:'gemini'}}]);
});

test('eligible deliveries receive fresh compositions and reject fabricated scores',async t=>{
  let now=1_800_002_000_000;
  t.mock.method(Date,'now',()=>now);
  process.env.GEMINI_API_KEY='mock';
  const describe=createCommentator();
  let calls=0;
  t.mock.method(globalThis,'fetch',async (_url,options)=>{
    calls++;
    const data=JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
    const composed=data.openers[1]+data.outcomes[1]+data.endings[1];
    return response(calls===3 ? composed+' Record partnership of 999!' : composed);
  });
  for (const seq of [1,2,3]) {
    now+=31_000;
    const result=await describe({...ball,seq,legal:true,over:0,
      score:{battingTeam:'Waves',runs:seq*4,wickets:0,legalBalls:seq,target:null}});
    assert.equal(result.source,seq===3?'template':'gemini');
    if(seq!==3) assert.ok(result.text.includes('Waves '+seq*4+'/0.'));
    assert.doesNotMatch(result.text,/999/);
  }
  assert.equal(calls,3);
});
