import { safeDisplayName } from './names.js';
import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { requireAuth } from './auth.js';
import type { Ball, Score } from './engine.js';

import type { MatchReads } from './reads.js';

const buckets = ['0-5', '6-10', '11+'] as const;
const oversPerInnings = 5;

type Bucket = typeof buckets[number];
type Target = { innings: number; over: number };
type Prediction = Target & { bucket: Bucket; points: number | null; voided: boolean };

function isBucket(value: unknown): value is Bucket {
  return typeof value === 'string' && buckets.some(bucket => bucket === value);
}

export function pointsFor(bucket: string, runs: number): number {
  if (!isBucket(bucket)) throw new RangeError('Invalid prediction bucket');
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  const distance = Math.abs(buckets.indexOf(bucket) - actual);
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

function inningsEnded(score: Score): boolean {
  return score.legalBalls >= oversPerInnings * 6 || score.wickets >= 10 ||
    (score.target !== null && score.runs >= score.target);
}

function openTarget(score: Score, latest: Ball | null): Target {
  if (!latest) return { innings: score.innings, over: 0 };
  if (inningsEnded(latest.score) || latest.over === oversPerInnings - 1) {
    return { innings: latest.innings + 1, over: 0 };
  }
  // Even an illegal delivery starts its over. A completed over has the same next target.
  return { innings: latest.innings, over: latest.over + 1 };
}

export function completesOver(ball: Ball): boolean {
  return ball.legal && ball.score.legalBalls === (ball.over + 1) * 6;
}

export function affectsLeaderboard(ball: Ball): boolean {
  return completesOver(ball) || inningsEnded(ball.score);
}

export async function settle(client: PoolClient, ball: Ball): Promise<void> {
  const ended = inningsEnded(ball.score);
  const completed = completesOver(ball);

  if (completed) {
    const pending = await client.query<{ bucket: Bucket }>(
      `SELECT bucket FROM predictions
       WHERE match_id = $1 AND innings = $2 AND "over" = $3
         AND points IS NULL AND NOT voided LIMIT 1`,
      [ball.matchId, ball.innings, ball.over],
    );

    if (pending.rows.length > 0) {
      const { rows: [total] } = await client.query<{ runs: number }>(
        `SELECT COALESCE(SUM((payload->>'batRuns')::integer +
                             (payload->>'extras')::integer), 0)::integer AS runs
         FROM balls WHERE match_id = $1 AND seq <= $2
           AND (payload->>'innings')::int = $3 AND payload->>'over' = $4`,
        [ball.matchId, ball.seq, String(ball.innings), String(ball.over)],
      );

      // One update for all buckets, using the same scoring rule as the UI tests.
      await client.query(
        `UPDATE predictions SET points = CASE bucket
           WHEN '0-5' THEN $4::int WHEN '6-10' THEN $5::int ELSE $6::int END
         WHERE match_id = $1 AND innings = $2 AND "over" = $3
           AND points IS NULL AND NOT voided`,
        [ball.matchId, ball.innings, ball.over, ...buckets.map(bucket => pointsFor(bucket,total.runs))],
      );
    }
  }

  // Any remaining picks for an ended innings represent incomplete or abandoned overs.
  // Earlier innings are also closed, including when the simulator resumes a new one.
  await client.query(
    `UPDATE predictions SET voided = true
     WHERE match_id = $1 AND points IS NULL AND NOT voided
       AND (innings < $2 OR ($3::boolean AND innings = $2))`,
    [ball.matchId, ball.innings, ended],
  );
}

export async function leaderboard(pool: Pool): Promise<Array<{
  userId: string; name: string; points: number; correct: number;
}>> {
  const result = await pool.query<{ userId: string; name: string; points: number; correct: number }>(
    `WITH current_game AS (
       SELECT (((score->>'innings')::integer - 1) / 2) * 2 + 1 AS first_innings
       FROM matches WHERE id = 'demo'
     )
     SELECT p.user_id AS "userId", u.name, SUM(p.points)::integer AS points,
            (COUNT(*) FILTER (WHERE p.points = 10))::integer AS correct
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     CROSS JOIN current_game g
     WHERE p.match_id = 'demo' AND p.innings BETWEEN g.first_innings AND g.first_innings + 1
       AND p.points IS NOT NULL AND NOT p.voided
     GROUP BY p.user_id, u.name
     ORDER BY points DESC, p.user_id ASC`,
  );
  return result.rows.map(row => ({ ...row, name: safeDisplayName(row.name) }));
}

export function predictions(pool: Pool, secret: string, reads?: Pick<MatchReads, 'leaderboard'>): Router {
  const router = Router();
  const auth = requireAuth(pool, secret);

  router.get('/leaderboard', async (_req, res) => {
    res.json(await (reads ? reads.leaderboard() : leaderboard(pool)));
  });

  router.get('/predictions', auth, async (_req, res) => {
    const { rows: [match] } = await pool.query<{
      score: Score; latest: Ball | null; predictions: Prediction[];
    }>(
      `SELECT m.score, b.payload AS latest, COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'innings', p.innings, 'over', p."over", 'bucket', p.bucket,
           'points', p.points, 'voided', p.voided
         ) ORDER BY p.innings, p."over")
         FROM predictions p WHERE p.match_id = m.id AND p.user_id = $1 AND p.innings >= (((m.score->>'innings')::int - 1) / 2) * 2 + 1
       ), '[]'::jsonb) AS predictions
       FROM matches m LEFT JOIN balls b ON b.match_id = m.id AND b.seq = m.seq
       WHERE m.id = 'demo'`,
      [res.locals.user.id],
    );
    res.json({
      target: match ? openTarget(match.score, match.latest) : null,
      predictions: match?.predictions ?? [],
    });
  });

  router.post('/predictions', auth, async (req, res) => {
    const { innings, over, bucket } = req.body ?? {};
    if (!Number.isSafeInteger(innings) || innings < 1 || innings > 2147483647 ||
        !Number.isInteger(over) || over < 0 || over >= oversPerInnings || !isBucket(bucket)) {
      res.status(400).json({ error: 'Invalid prediction' });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [match] } = await client.query<{ seq: number; score: Score }>(
        "SELECT seq, score FROM matches WHERE id = 'demo' FOR UPDATE",
      );

      let target: Target | null = null;
      if (match) {
        const { rows: [latest] } = await client.query<{ payload: Ball }>(
          "SELECT payload FROM balls WHERE match_id = 'demo' AND seq <= $1 ORDER BY seq DESC LIMIT 1",
          [match.seq],
        );
        target = openTarget(match.score, latest?.payload ?? null);
      }

      if (!target || target.innings !== innings || target.over !== over) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Prediction target is locked' });
        return;
      }

      const { rows: [prediction] } = await client.query<Prediction>(
        `INSERT INTO predictions (match_id, innings, "over", user_id, bucket)
         VALUES ('demo', $1, $2, $3, $4)
         ON CONFLICT (match_id, innings, "over", user_id) DO NOTHING
         RETURNING innings, "over", bucket, points, voided`,
        [innings, over, res.locals.user.id, bucket],
      );
      await client.query('COMMIT');

      if (!prediction) {
        res.status(409).json({ error: 'Prediction already submitted' });
        return;
      }
      res.status(201).json(prediction);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  return router;
}
