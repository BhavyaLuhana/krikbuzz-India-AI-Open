import { Router } from 'express';
import { createECDH, ECDH } from 'node:crypto';
import type { Pool } from 'pg';
import type { PushSubscription } from 'web-push';
import * as webpush from 'web-push';
import { requireAuth } from './auth.js';
import type { Ball } from './engine.js';

type Config = webpush.VapidKeys & {subject: string};

export function pushConfig(env = process.env): Config | null {
  const {VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject} = env;
  if (!publicKey || !privateKey || !subject) return null;
  try {
    const pair = createECDH('prime256v1');
    pair.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    if (pair.getPublicKey().toString('base64url') !== publicKey) return null;
    if (!['https:', 'mailto:'].includes(new URL(subject).protocol)) return null;
    webpush.getVapidHeaders('https://fcm.googleapis.com', subject, publicKey, privateKey, 'aes128gcm');
    return {publicKey, privateKey, subject};
  } catch { return null; }
}

// Only permit known browser push services. Never issue requests to arbitrary supplied URLs.
function subscription(body: unknown): PushSubscription | null {
  const { endpoint, keys } = (body ?? {}) as Partial<PushSubscription>;
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !keys ||
      typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        url.hash || url.href !== endpoint || url.pathname === '/') return null;
    const host = url.hostname;
    if (!(host === 'fcm.googleapis.com' && url.pathname.startsWith('/fcm/')) &&
        host !== 'updates.push.services.mozilla.com' && !/^[a-z0-9-]+\.push\.apple\.com$/.test(host) &&
        !/^[a-z0-9-]+\.notify\.windows\.com$/.test(host)) return null;
    const point = Buffer.from(keys.p256dh, 'base64url');
    const auth = Buffer.from(keys.auth, 'base64url');
    if (point.length !== 65 || point[0] !== 4 || auth.length !== 16 ||
        point.toString('base64url') !== keys.p256dh || auth.toString('base64url') !== keys.auth) return null;
    ECDH.convertKey(point, 'prime256v1');
    return {endpoint, keys:{p256dh:keys.p256dh, auth:keys.auth}};
  } catch { return null; }
}

export function pushRouter(pool: Pool, secret: string, config: Config | null) {
  const router = Router({strict:true, caseSensitive:true});
  router.get('/config', (_req,res) => { res.json({publicKey:config?.publicKey ?? null}); });
  router.post('/subscribe', requireAuth(pool,secret));
  router.post(['/subscribe','/status','/unsubscribe'], async (req,res) => {
    const sub = subscription(req.body);
    if (!sub) { res.status(400).json({error:'Invalid push subscription'}); return; }
    const params = [sub.endpoint, sub.keys.p256dh, sub.keys.auth];
    try {
      // Require both browser keys as well as the endpoint for device-local management.
      if (req.path === '/unsubscribe') {
        await pool.query('DELETE FROM wicket_subscriptions WHERE endpoint=$1 AND p256dh=$2 AND auth_secret=$3', params);
        res.json({expiresAt:null});
        return;
      }
      if (req.path === '/status') {
        const result = await pool.query(`SELECT expires_at FROM wicket_subscriptions
          WHERE endpoint=$1 AND p256dh=$2 AND auth_secret=$3 AND expires_at>now()`, params);
        res.json({expiresAt:result.rows[0]?.expires_at ?? null});
        return;
      }
      if (!config) { res.status(503).json({error:'Wicket alerts are unavailable'}); return; }
      await pool.query('DELETE FROM wicket_subscriptions WHERE expires_at<=now()');
      const result = await pool.query(`
        INSERT INTO wicket_subscriptions (endpoint,p256dh,auth_secret,user_id,slot,expires_at,last_seq)
        SELECT $1,$2,$3,$4,free.slot,now()+interval '15 minutes',m.seq
        FROM matches m CROSS JOIN LATERAL (
          SELECT n AS slot FROM generate_series(1,5) n WHERE NOT EXISTS
            (SELECT 1 FROM wicket_subscriptions WHERE user_id=$4 AND slot=n AND endpoint<>$1)
          ORDER BY n LIMIT 1
        ) free WHERE m.id='demo'
        ON CONFLICT (endpoint) DO UPDATE SET id=gen_random_uuid(), user_id=excluded.user_id, slot=excluded.slot,
          expires_at=excluded.expires_at, last_seq=GREATEST(wicket_subscriptions.last_seq,excluded.last_seq)
          WHERE wicket_subscriptions.auth_secret=excluded.auth_secret AND wicket_subscriptions.p256dh=excluded.p256dh
        RETURNING expires_at`, [...params, res.locals.user.id]);
      if (!result.rowCount) { res.status(409).json({error:'Device limit or subscription conflict'}); return; }
      res.json({expiresAt:result.rows[0].expires_at});
    } catch {
      // Provider endpoints and keys must never appear in database error logs.
      res.status(503).json({error:'Could not update wicket alerts. Please retry.'});
    }
  });
  return router;
}

type Recipient = {id:string, endpoint:string, p256dh:string, auth_secret:string, expires_at:Date};
export function wicketSender(pool: Pool, config: Config | null, send = webpush.sendNotification) {
  const pending: Ball[] = [];
  let running = false;
  let stopped = false;
  async function deliver(ball: Ball) {
    if (!config || Date.now()-ball.recordedAt > 30000) return;
    // Claim once before sending. A repeated publication cannot notify the same device twice.
    await pool.query('DELETE FROM wicket_subscriptions WHERE expires_at<=now()');
    const { rows } = await pool.query<Recipient>(`UPDATE wicket_subscriptions SET last_seq=$1
      WHERE last_seq<$1 AND expires_at>now() RETURNING id,endpoint,p256dh,auth_secret,expires_at`,[ball.seq]);
    const {score} = ball;
    const payload = JSON.stringify({type:'wicket',seq:ball.seq,
      title:'Wicket! ' + score.battingTeam + ' ' + score.runs + '/' + score.wickets,
      body:ball.batter + ' out · ' + score.overs + ' overs · Match ' + Math.ceil(ball.innings/2)});
    let next = 0;
    async function consume() {
      while (!stopped && next < rows.length) {
        const row = rows[next++];
        const remaining = Math.min(row.expires_at.getTime(), ball.recordedAt+30000)-Date.now();
        if (remaining < 1000) continue;
        const sub = subscription({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth_secret}});
        if (!sub) continue;
        try {
          await send(sub,payload,{vapidDetails:config!,timeout:4000,TTL:Math.floor(remaining/1000),
            urgency:'high',topic:'wicket-'+ball.seq});
        } catch (error) {
          const status = (error as {statusCode?:number})?.statusCode;
          if (status===404 || status===410) {
            await pool.query('DELETE FROM wicket_subscriptions WHERE id=$1 AND last_seq=$2',
              [row.id,ball.seq]);
          } else console.warn('Wicket push failed', {seq:ball.seq,status});
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(4,rows.length)},consume));
  }
  async function drain() {
    while (!stopped && pending.length) {
      try { await deliver(pending.shift()!); }
      catch { console.warn('Wicket push queue unavailable'); }
    }
    running = false;
  }
  return {
    enqueue(ball:Ball) {
      if (!config || stopped || !ball.wicket) return;
      if (pending.length >= 12) pending.shift();
      pending.push(ball);
      if (!running) { running = true; setImmediate(() => void drain()); }
    },
    stop() { stopped = true; pending.length = 0; }
  };
}
