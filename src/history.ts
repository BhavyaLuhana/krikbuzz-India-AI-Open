import type { Pool } from 'pg';
import type { Ball } from './engine.js';

export function parseSince(raw: unknown): number | null {
  if (raw === undefined) return 0;
  if (typeof raw !== 'string' || !/^[0-9]+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n <= 2147483647 ? n : null;
}

export async function head(pool: Pool): Promise<number> {
  const result = await pool.query("SELECT seq FROM matches WHERE id='demo'");
  if (!result.rows.length) throw new Error('Run npm run migrate to initialize demo');
  return result.rows[0].seq;
}

export async function readPage(pool: Pool, since: number, through: number): Promise<Ball[]> {
  const result = await pool.query<{payload: Ball}>(
    'SELECT payload FROM balls WHERE match_id=$1 AND seq>$2 AND seq<=$3 ORDER BY seq LIMIT 256',
    ['demo', since, through]);
  return result.rows.map(row => row.payload);
}
