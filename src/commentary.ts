import type { Pool } from 'pg';
import type { Ball } from './engine.js';
import { createCommentator, lines } from './ai.js';

// A bounded, single-consumer loop. A crash leaves the pending bit set for retry.
export function startCommentary(pool:Pool, publish:(frame:object)=>void, hasAudience=()=>true) {
  // No audience means no model spend. The factual fallback is still persisted.
  const commentary = createCommentator();
  let busy = false;
  let stopped = false;
  async function drain() {
    if (busy || stopped) return;
    busy = true;
    try {
      while (!stopped) {
        const {rows} = await pool.query<{payload:Ball}>(
          "SELECT payload FROM balls WHERE match_id='demo' AND commentary_pending ORDER BY seq LIMIT 1");
        const ball = rows[0]?.payload;
        if (!ball) break;
        const {text,source} = hasAudience() ? await commentary(ball)
          : {text:lines(ball)[ball.seq % 2], source:'template'};
        if (stopped) break;
        const updated = await pool.query(
          "UPDATE balls SET payload=payload || $2::jsonb, commentary_pending=false WHERE match_id='demo' AND seq=$1 AND commentary_pending",
          [ball.seq,{commentary:text, commentarySource:source}]);
        if (updated.rowCount) publish({type:'commentary', seq:ball.seq, text, source});
      }
    } catch { console.warn('Commentary queue will retry'); }
    finally { busy = false; }
  }
  const timer = setInterval(drain, 5000);
  return {wake: () => { void drain(); }, stop: () => { stopped = true; clearInterval(timer); }};
}
