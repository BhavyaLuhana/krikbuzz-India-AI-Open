import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';

export function clusterConfig(env:NodeJS.ProcessEnv) {
  const url = env.REDIS_URL?.trim();
  const role = env.HUB_ROLE?.trim() || 'primary';
  const channel = env.REDIS_CHANNEL?.trim() || 'krikbuzz:demo:v1';
  if (role !== 'primary' && role !== 'replica') throw Error('Invalid HUB_ROLE');
  if (!url && role==='replica') throw Error('HUB_ROLE=replica requires REDIS_URL');
  if (!url) return null;
  if (!/^rediss?:\/\//.test(url) || !URL.canParse(url)) throw Error('Invalid REDIS_URL');
  return {url,channel,role};
}

type Hub = {wake():void; hasAudience():boolean; emit(frame:object):void};
type Config = NonNullable<ReturnType<typeof clusterConfig>>;

// Redis supplies notifications only. A remote sequence never becomes a ball
// or moves a client cursor without a matching committed PostgreSQL row.
export function connectRelay(config:Config, hub:Hub, invalidate:()=>void) {
  const origin = randomUUID();
  const options = {enableOfflineQueue:false, maxRetriesPerRequest:0, autoResubscribe:false,
    commandTimeout:2000, connectTimeout:3000, retryStrategy:(n:number)=>Math.min(n*250,5000)};
  const sender = new Redis(config.url,options);
  const receiver = new Redis(config.url,options);
  let stopped = false, remoteUntil = 0, lastWarning = -Infinity;
  function warn() {
    if (!stopped && Date.now()-lastWarning>30000) {
      lastWarning = Date.now();
      console.warn('Redis relay interrupted. Delivery polling remains active.');
    }
  }
  function send(frame:object) {
    if (sender.status==='ready' && !stopped)
      void sender.publish(config.channel,JSON.stringify({origin,frame})).catch(warn);
  }
  function presence() {
    if (hub.hasAudience()) send({type:'audience'});
  }
  sender.on('error',warn).on('ready',presence);
  receiver.on('error',warn).on('ready',()=>{
    void receiver.subscribe(config.channel).then(()=>{
      if (stopped) return;
      console.info('Redis relay subscribed',config.role);
      hub.wake();
    }).catch(()=>{warn(); if (!stopped) receiver.disconnect(true);});
  });
  receiver.on('message',(channel,data)=>{
    if (stopped || channel!==config.channel || data.length>65536) return;
    try {
      const packet = JSON.parse(data);
      if (typeof packet?.origin!=='string' || packet.origin===origin) return;
      const frame = packet.frame;
      switch (frame?.type) {
        case 'audience': remoteUntil=Date.now()+12000; return;
        case 'commit': if (Number.isSafeInteger(frame.seq) && frame.seq>0) hub.wake(); return;
        case 'commentary':
          if (!Number.isSafeInteger(frame.seq) || typeof frame.text!=='string') return;
          invalidate();
          break;
        case 'summary':
          if (!Number.isSafeInteger(frame.seq) || frame.summary?.seq!==frame.seq) return;
          break;
        case 'chat':
          if (typeof frame.message?.id!=='string' || typeof frame.message.text!=='string') return;
          break;
        default: return;
      }
      hub.emit(frame);
    } catch { warn(); }
  });
  const timer = setInterval(presence,4000);
  return {send, presence, hasAudience:()=>Date.now()<remoteUntil, stop(){
    stopped=true;
    clearInterval(timer);
    sender.disconnect();
    receiver.disconnect();
  }};
}
