import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clusterConfig } from '../dist/relay.js';

test('no Redis by default and no accidental replica without a relay',()=>{
  assert.equal(clusterConfig({}),null);
  assert.equal(clusterConfig({REDIS_URL:'   ',HUB_ROLE:'primary'}),null);
  assert.throws(()=>clusterConfig({HUB_ROLE:'replica'}),/REDIS_URL/);
  assert.throws(()=>clusterConfig({HUB_ROLE:'unknown'}),/HUB_ROLE/);
});

test('cluster roles share a default channel and support private TLS URLs',()=>{
  const url='rediss://localhost:6379';
  assert.deepEqual(clusterConfig({REDIS_URL:url}),{role:'primary',url,channel:'krikbuzz:demo:v1'});
  assert.deepEqual(clusterConfig({REDIS_URL:url,HUB_ROLE:'replica',REDIS_CHANNEL:'test'}),
    {role:'replica',url,channel:'test'});
  assert.throws(()=>clusterConfig({REDIS_URL:'http://localhost'}),/Invalid REDIS_URL/);
});
