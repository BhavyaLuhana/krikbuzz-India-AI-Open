// Exercise the built server twice against one private local schema and channel.
// A loopback proxy lets us interrupt only this test's replica Redis connections.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { Redis } from 'ioredis';
import { WebSocket } from 'ws';

const db = new URL(process.env.DATABASE_URL);
const redis = new URL(process.env.REDIS_URL || 'redis://127.0.0.1:6380');
for (const url of [db,redis]) assert(['localhost','127.0.0.1'].includes(url.hostname),'Local services only');
assert.equal(redis.protocol,'redis:');
assert.equal(db.search,'','Use a local database URL without query parameters');
const schema = 'g1_'+randomUUID().replaceAll('-','');
const admin = new pg.Client({connectionString:db.href});
db.searchParams.set('options','-c search_path='+schema);
const pool = new pg.Pool({connectionString:db.href});
const key = randomUUID();
const children = [], sockets = [], links = new Set();
let interrupted = false, created = false;
const proxy = createServer(socket=>{
  if (interrupted) return socket.destroy();
  const target = connect(Number(redis.port||6379),redis.hostname);
  for (const stream of [socket,target]) {
    links.add(stream);
    stream.on('error',()=>stream.destroy());
    stream.on('close',()=>{links.delete(stream);socket.destroy();target.destroy();});
  }
  socket.pipe(target).pipe(socket);
});
async function listen(server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return server.address().port;
}
async function until(ready, label) {
  for (let i=0;i<400;i++) {
    if (ready()) return;
    await delay(25);
  }
  throw Error('Timeout waiting for '+label);
}
async function launch(role, url) {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise(resolve=>probe.close(resolve));
  const child = spawn(process.execPath,['dist/server.js'],{
    windowsHide:true, stdio:['ignore','pipe','pipe'],
    env:{...process.env,DATABASE_URL:db.href,PORT:String(port),JWT_SECRET:key,
      HUB_ROLE:role,REDIS_CHANNEL:schema,REDIS_URL:url,GEMINI_API_KEY:'',
      VAPID_PUBLIC_KEY:'',VAPID_PRIVATE_KEY:'',VAPID_SUBJECT:''}
  });
  children.push(child);
  let logs = '';
  child.stdout.on('data',chunk=>{logs+=chunk;});
  child.stderr.on('data',chunk=>{
    if (!/Wicket alerts disabled|Redis relay interrupted|WebSocket closed/.test(String(chunk)))
      console.warn(role,String(chunk).slice(0,200));
  });
  await until(()=>logs.includes('listening on port') && logs.includes('Redis relay subscribed'),role);
  return {host:'127.0.0.1:'+port,subscriptions:()=>logs.split('Redis relay subscribed').length-1};
}
async function watch(node, since) {
  const ws = new WebSocket('ws://'+node.host+'/ws?matchId=demo&since='+since);
  const client = {ws,seqs:[],events:[],since};
  sockets.push(client);
  ws.on('message',data=>{
    const frame = JSON.parse(data);
    if (frame.type==='ball') client.seqs.push(frame.seq);
    else client.events.push(frame);
  });
  ws.on('error',()=>{client.failed=true;});
  await once(ws,'open');
  return client;
}
const bus = new Redis(redis.href,{lazyConnect:true,retryStrategy:()=>null,connectTimeout:3000});
bus.on('error',()=>console.warn('Start local Redis with the scaling profile'));
try {
  await bus.connect();
  await admin.connect();
  await admin.query('CREATE SCHEMA '+schema);
  created=true;
  assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name,schema);
  for(let n=1;n<=9;n++) await pool.query(await readFile('db/00'+n+'.sql','utf8'));
  const {rows:[user]} = await pool.query("INSERT INTO users(name,email,password_hash,role) VALUES ('QA','qa@example.org','unused','admin') RETURNING id");
  const token=jwt.sign({},key,{subject:user.id,expiresIn:90});
  const proxied = new URL(redis);
  proxied.hostname='127.0.0.1';
  proxied.port=String(await listen(proxy));
  const a=await launch('primary',redis.href);
  const b=await launch('replica',proxied.href);
  const post=(node,path)=>fetch('http://'+node.host+'/api/matches/demo/'+path,{
    method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000)});
  const push=async node=>{
    const response=await post(node,'simulate');
    assert.equal(response.status,200);
    return (await response.json()).seq;
  };
  const start=(await pool.query('SELECT seq FROM matches')).rows[0].seq;
  const fans=await Promise.all(Array.from({length:50},(_,i)=>watch(i%2?a:b,start)));
  const caught=seq=>until(()=>fans.every(c=>c.seqs.at(-1)>=seq),'all clients through '+seq);
  const first=await push(b);
  await caught(first);
  await until(()=>fans.every(c=>c.events.some(e=>e.type==='commentary' && e.seq===first)),'cross-node commentary');
  const results=await Promise.all(Array.from({length:6},(_,i)=>post(i%2?a:b,'chat').then(r=>r.status)));
  assert.deepEqual(results.sort(),[422,422,422,422,422,429]);
  const reconnect=fans.pop();
  reconnect.ws.close();
  await once(reconnect.ws,'close');
  interrupted=true;
  for(const link of links) link.destroy();
  let through=0;
  for(let i=0;i<3;i++) through=await push(a);
  await caught(through);
  const recovered=await watch(b,reconnect.seqs.at(-1));
  fans.push(recovered);
  await caught(through);
  interrupted=false;
  await until(()=>b.subscriptions()>=2,'Redis resubscription');
  const writes=await Promise.all(Array.from({length:35},(_,i)=>push(i%2?a:b)));
  through=Math.max(...writes);
  await caught(through);
  await until(()=>fans.every(c=>c.events.some(e=>e.type==='summary')),'innings summary');
  const hint=JSON.stringify({origin:'test',frame:{type:'commit',seq:first}});
  await bus.publish(schema,hint);
  await bus.publish(schema,hint);
  await delay(350);
  const {rows}=await pool.query('SELECT seq FROM balls ORDER BY seq');
  for(const c of [...fans,reconnect]) {
    assert(!c.failed);
    if(c!==reconnect) assert.equal(c.ws.readyState,WebSocket.OPEN);
    const end=c===reconnect ? c.seqs.at(-1) : through;
    assert.deepEqual(c.seqs.filter(n=>n<=end),rows.map(r=>r.seq).filter(n=>n>c.since && n<=end));
  }
  console.log({servers:2,clients:50,start,through,gaps:0,duplicates:0,redisRecovery:true,
    crossNodeReplay:true,commentary:true,summary:true,sharedChatLimit:true});
} finally {
  for(const c of sockets) c.ws.terminate();
  for(const child of children) if(child.exitCode===null) child.kill();
  proxy.close();
  for(const link of links) link.destroy();
  bus.disconnect();
  await pool.end();
  if(created) await admin.query('DROP SCHEMA '+schema+' CASCADE');
  await admin.end();
}
