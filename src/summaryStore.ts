import type { Pool } from 'pg';
import type { Summary } from './summary.js';

export async function saveSummary(pool: Pool, summary: Summary): Promise<boolean> {
  const result = await pool.query(
    `INSERT INTO innings_summaries (match_id, innings, seq, payload)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (match_id, innings) DO NOTHING
     RETURNING innings`,
    ['demo', summary.innings, summary.seq, summary],
  );
  return result.rows.length > 0;
}

export async function latestSummaries(pool: Pool): Promise<Summary[]> {
  const result = await pool.query<{ payload: Summary }>(
    `SELECT payload FROM innings_summaries
     WHERE match_id = $1 ORDER BY innings DESC LIMIT 2`,
    ['demo'],
  );
  return result.rows.map(row => row.payload);
}
