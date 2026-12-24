import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { report } from '../scripts/diagnostics.mjs';
import { createApp } from '../dist/app.js';
import { markCommit,recordBroadcast } from '../dist/timing.js';

test('diagnostic endpoint keeps 256 timings, no user data and no replay entries',async t=>{
  for(let seq=1;seq<=260;seq++){
    const ball={seq,recordedAt:Date.now(),text:'private'};
    markCommit(ball,performance.now(),performance.now());
    recordBroadcast(ball,performance.now(),50);
  }
  recordBroadcast({seq:261},performance.now(),50);
  const server=createApp({},'test').listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/api/time';
  assert.deepEqual(Object.keys(await (await fetch(url)).json()),['now']);
  const {broadcasts}=await (await fetch(url+'?diagnostics=1')).json();
  assert.equal(broadcasts.length,256);
  assert.equal(broadcasts[0].seq,5);
  assert.equal(broadcasts.at(-1).seq,260);
  assert.deepEqual(Object.keys(broadcasts[0]).sort(),['clients','commitToEnqueueMs','enqueuedAt','fanoutMs','recordedAt','seq']);
});

test('late arrival is correlated with its exact broadcast and only overlapping stalls',()=>{
  const ball={seq:9,recordedAt:1000};
  const live=[1050,2190].map(received=>({balls:[{ball,received}]}));
  const timings=[{...ball,enqueuedAt:1020,commitToEnqueueMs:3}];
  const observations={pauses:[{from:1050,to:1200,lag:100},{from:2201,to:2601,lag:350}],
    probes:[{from:1050,to:1300},{from:2000}]};
  const result=report(live,9,10,5,timings,observations);
  const [row]=result.deliveries;
  assert.equal(row.late,1);
  assert.equal(row.slowestClient,2);
  assert.equal(row.recordedToEnqueueMs,20);
  assert.equal(row.estimatedAfterEnqueueMs,1180);
  assert.equal(row.localPauseMs,100);
  assert.equal(row.overlappingPingMs,250);
  assert.equal(result.unansweredAtStop,1);
  assert.equal(report(live,9,10,5,[],observations).deliveries[0].estimatedAfterEnqueueMs,null);
});
