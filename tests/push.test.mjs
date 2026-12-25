import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { PGlite } from '@electric-sql/pglite';
import jwt from 'jsonwebtoken';
import { generateVAPIDKeys, generateRequestDetails } from 'web-push';
import { createApp } from '../dist/app.js';
import { pushConfig, wicketSender } from '../dist/push.js';
import { attachHub } from '../dist/hub.js';
import WebSocket from 'ws';

const keys = generateVAPIDKeys();
const env = {VAPID_SUBJECT:'https://example.org',VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey};
const device = { endpoint:'https://fcm.googleapis.com/fcm/send/device',
  keys:{p256dh:generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')} };

test('disabled and mismatched VAPID configuration fail closed', () => {
  assert.equal(pushConfig({}),null);
  assert.equal(pushConfig({...env,VAPID_PRIVATE_KEY:generateVAPIDKeys().privateKey}),null);
  assert.equal(pushConfig(env).publicKey,keys.publicKey);
});

test('device opt-in, live wicket delivery, expiry and removal', {timeout:30000}, async t=>{
  const db = new PGlite();
  t.after(()=>db.close());
  for (const id of ['001','002','007','007']) await db.exec(await readFile('db/'+id+'.sql','utf8'));
  const pool = {query:db.query.bind(db)};
  const {rows:[user]} = await db.query("INSERT INTO users(email,name,password_hash) VALUES ('fan@example.org','Fan','unused') RETURNING id");
  const secret = 'push-test-only';
  const token = jwt.sign({},secret,{subject:user.id,expiresIn:60});
  Object.assign(process.env,env);
  const server = createApp(pool,secret).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base = 'http://127.0.0.1:'+server.address().port;
  const api = base+'/api/push/';
  const post = (path, body=device, auth=false)=>fetch(api+path,{method:'POST',
    headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify(body)});
  assert.deepEqual(await (await fetch(api+'config')).json(),{publicKey:keys.publicKey});
  assert.equal((await post('subscribe')).status,401);
  for(const endpoint of ['http://fcm.googleapis.com/fcm/send/x','https://example.org/x','https://fcm.googleapis.com.example.org/fcm/send/x']){
    assert.equal((await post('subscribe',{...device,endpoint},true)).status,400);
  }
  assert.equal((await post('subscribe',{...device,keys:{}},true)).status,400);
  for(let i=0;i<2;i++){
    const result=await post('subscribe',device,true);
    assert.equal(result.status,200);
    const seconds=(Date.parse((await result.json()).expiresAt)-Date.now())/1000;
    assert(seconds>880 && seconds<=905);
  }
  const other={...device,keys:{...device.keys,auth:randomBytes(16).toString('base64url')}};
  await post('unsubscribe',other);
  assert.equal((await (await post('status',other)).json()).expiresAt,null);
  assert.ok((await (await post('status')).json()).expiresAt);
  const devices=Array.from({length:5},(_,i)=>({...device,endpoint:device.endpoint+i}));
  for(const d of devices.slice(0,4))assert.equal((await post('subscribe',d,true)).status,200);
  assert.equal((await post('subscribe',devices[4],true)).status,409);
  for(const d of devices.slice(0,3))await post('unsubscribe',d);
  await db.query("UPDATE wicket_subscriptions SET expires_at=now()-interval '1 second' WHERE endpoint=$1",[devices[3].endpoint]);
  const calls=[];
  const gate=Promise.withResolvers();
  const sender=wicketSender(pool,pushConfig(env),async (sub,payload,options)=>{
    calls.push({sub,payload,options});
    await gate.promise;
    if(JSON.parse(payload).seq===4) throw {statusCode:410};
  });
  const hub=attachHub(server,pool,0,sender.enqueue);
  const socket=new WebSocket(base.replace('http','ws')+'/ws?matchId=demo&since=0');
  t.after(()=>{gate.resolve();socket.terminate();hub.stop();sender.stop();});
  await once(socket,'open');
  const ball=seq=>({type:'ball',matchId:'demo',seq,innings:1,wicket:seq%2===0,batter:'Arjun',
    recordedAt:Date.now(),score:{battingTeam:'Waves',runs:20,wickets:1,overs:'1.2',legalBalls:8}});
  async function publish(seq){
    const msg=once(socket,'message');
    hub.committed(ball(seq));
    assert.equal(JSON.parse((await msg)[0]).seq,seq);
  }
  await publish(1);
  await publish(2);
  for(let i=0;i<100 && !calls.length;i++)await sleep(10);
  assert.equal(calls.length,1);
  await publish(3); // push is still blocked
  const {sub,payload,options}=calls[0];
  assert.equal(sub.endpoint,device.endpoint);
  assert.equal(JSON.parse(payload).seq,2);
  assert.match(JSON.parse(payload).title,/Waves 20\/1/);
  const encrypted=generateRequestDetails(sub,payload,options);
  assert.equal(encrypted.headers['Content-Encoding'],'aes128gcm');
  assert(!encrypted.body.includes('Arjun'));
  sender.enqueue(ball(2));
  gate.resolve();
  await publish(4);
  for(let i=0;i<100;i++){
    if(!(await db.query('SELECT 1 FROM wicket_subscriptions')).rows.length) break;
    await sleep(10);
  }
  assert.deepEqual(calls.map(c=>JSON.parse(c.payload).seq),[2,4]);
  assert.equal((await db.query('SELECT 1 FROM wicket_subscriptions')).rows.length,0);
  await post('subscribe',device,true);
  assert.equal((await post('unsubscribe')).status,200);
  assert.equal((await (await post('status')).json()).expiresAt,null);
});
