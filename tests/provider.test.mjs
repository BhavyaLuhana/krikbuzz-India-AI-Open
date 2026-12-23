import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCommentator, moderate, lines } from '../dist/ai.js';
import { startCommentary } from '../dist/commentary.js';
import { setTimeout as sleep } from 'node:timers/promises';

const ball = {seq:10, batter:'A',bowler:'B',batRuns:4,extras:0,extraType:null,wicket:false};
const response = text => Response.json({candidates:[{content:{parts:[{text}]}}]});
test('Gemini adapter validates verdicts and rejects invented commentary', async t => {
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
  output = lines(ball)[0];
  const describe = createCommentator();
  assert.deepEqual(await describe(ball),{source:'gemini',text:output});
  const cached = await describe({...ball,batter:'Someone else'});
  assert.equal(cached.source,'gemini-cache');
  assert.match(cached.text,/Someone else/);
});

test('commentary worker stores before publishing and never emits a ball frame', async t => {
  process.env.GEMINI_API_KEY = 'mock';
  let resolve;
  const delayed = new Promise(done => {resolve = done});
  t.mock.method(globalThis,'fetch',() => delayed);
  let stored = false;
  const pool = {async query(sql,params) {
    if (sql.startsWith('SELECT')) return {rows:stored ? [] : [{payload:ball}]};
    assert.equal(params[0],10);
    assert.equal(params[1].commentary,lines(ball)[0]);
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
  resolve(response(lines(ball)[0]));
  await sleep(30);
  assert.deepEqual(events,[{stored:true,frame:{type:'commentary',seq:10,text:lines(ball)[0],source:'gemini'}}]);
});
