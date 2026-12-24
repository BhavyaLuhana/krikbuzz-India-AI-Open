import { markCommit } from './timing.js';
import { settle } from './predictions.js';
import type { Pool } from 'pg';

export interface Score {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  battingTeam: string;
  bowlingTeam: string;
  target: number | null;
}

export interface Ball {
  type: 'ball';
  matchId: 'demo';
  seq: number;
  innings: number;
  over: number;
  batter: string;
  bowler: string;
  batRuns: number;
  extras: number;
  extraType: null | 'wide' | 'no-ball' | 'bye' | 'leg-bye';
  wicket: boolean;
  legal: boolean;
  score: Score;
  recordedAt: number;
}

type Delivery = Pick<Ball, 'batRuns' | 'extras' | 'extraType' | 'wicket'>;

const teams = [
  {
    name: 'Mumbai Waves',
    players: ['Arjun Mehta', 'Rohan Patel', 'Ishaan Desai', 'Kabir Rao', 'Dev Shah',
      'Aman Joshi', 'Nikhil Kulkarni', 'Karan Naik', 'Yash Pawar', 'Vikram Sawant', 'Neel More'],
  },
  {
    name: 'Delhi Falcons',
    players: ['Aditya Sharma', 'Veer Singh', 'Rishabh Verma', 'Aryan Gupta', 'Dhruv Malik',
      'Harsh Sethi', 'Samar Khanna', 'Manav Bhatia', 'Kunal Yadav', 'Rahul Saini', 'Ankit Rana'],
  },
];

const BALLS_PER_INNINGS = 30;

function isLegal(delivery: Delivery): boolean {
  return delivery.extraType !== 'wide' && delivery.extraType !== 'no-ball';
}

export function scoreBall(score: Score, delivery: Delivery): Score {
  const runs = score.runs + delivery.batRuns + delivery.extras;
  const legalBalls = score.legalBalls + Number(isLegal(delivery));
  return {
    ...score,
    runs,
    wickets: score.wickets + Number(delivery.wicket),
    legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls === 0 ? 0 : runs * 6 / legalBalls,
  };
}

function inningsEnded(score: Score): boolean {
  return score.legalBalls >= BALLS_PER_INNINGS || score.wickets >= 10 ||
    (score.target !== null && score.runs >= score.target);
}

// Resolve the players for the next delivery from the committed post-ball positions.
export function crease(score: Score, striker: number, nonStriker: number) {
  if (inningsEnded(score)) return null;
  const batting = (score.innings - 1) % 2;
  return {
    batter: teams[batting].players[striker],
    partner: teams[batting].players[nonStriker],
    bowler: teams[1 - batting].players[10 - Math.floor(score.legalBalls / 6)],
  };
}

function startNextInnings(previous: Score): Score {
  const innings = previous.innings + 1;
  const batting = (innings - 1) % 2;
  return {
    innings,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    battingTeam: teams[batting].name,
    bowlingTeam: teams[1 - batting].name,
    target: innings % 2 === 0 ? previous.runs + 1 : null,
  };
}

// Hash the sequence to get a reproducible delivery across restarts and rollbacks.
function deliveryFor(seq: number, freeHit: boolean): Delivery {
  let hash = Math.imul(seq, 0x9e3779b1);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  const roll = ((hash ^ (hash >>> 13)) >>> 0) % 1000;
  if (roll < 35) {
    return { batRuns: 0, extras: roll < 3 ? 2 : 1, extraType: 'wide', wicket: false };
  }
  if (roll < 50) {
    return { batRuns: roll < 40 ? 0 : 4, extras: 1, extraType: 'no-ball', wicket: false };
  }
  if (roll < 75) {
    return { batRuns: 0, extras: roll < 68 ? 1 : 2, extraType: 'bye', wicket: false };
  }
  if (roll < 100) {
    return { batRuns: 0, extras: roll < 92 ? 1 : 2, extraType: 'leg-bye', wicket: false };
  }
  if (roll < 155 && !freeHit) {
    return { batRuns: 0, extras: 0, extraType: null, wicket: true };
  }
  const batRuns = roll < 425 ? 0 : roll < 740 ? 1 : roll < 840 ? 2 :
    roll < 855 ? 3 : roll < 955 ? 4 : 6;
  return { batRuns, extras: 0, extraType: null, wicket: false };
}

interface MatchRow {
  seq: number;
  score: Score;
  striker: number;
  non_striker: number;
}

export async function advance(pool: Pool, force = false): Promise<Ball | null> {
  const started = performance.now();
  const client = await pool.connect();
  const acquired = performance.now();
  try {
    await client.query('BEGIN');
    const result = await client.query<MatchRow>(`
      SELECT seq, score, striker, non_striker
      FROM matches WHERE id = 'demo' FOR UPDATE
    `);
    const match = result.rows[0];
    if (!match) {
      throw new Error('Demo match is missing; run migrations');
    }

    if (!force) {
      const due = await client.query<{ due: boolean }>(`
        SELECT next_due_at <= clock_timestamp() AS due FROM matches WHERE id = 'demo'
      `);
      if (!due.rows[0].due) {
        await client.query('COMMIT');
        return null;
      }
    }

    let { score, striker, non_striker: nonStriker } = match;
    const newInnings = inningsEnded(score);
    if (newInnings) {
      score = startNextInnings(score);
      striker = 0;
      nonStriker = 1;
    }

    // A wide or another no-ball does not consume a pending free hit.
    let freeHit = false;
    if (!newInnings && match.seq > 0) {
      const last = await client.query<{ extra_type: Ball['extraType'] }>(`
        SELECT payload->>'extraType' AS extra_type FROM balls
        WHERE match_id = 'demo' AND seq <= $1 AND (payload->>'innings')::int = $2
          AND payload->>'extraType' IS DISTINCT FROM 'wide'
        ORDER BY seq DESC LIMIT 1
      `, [match.seq, score.innings]);
      freeHit = last.rows[0]?.extra_type === 'no-ball';
    }

    const seq = match.seq + 1;
    const delivery = deliveryFor(seq, freeHit);
    const legal = isLegal(delivery);
    const over = Math.floor(score.legalBalls / 6);
    const { batter, bowler } = crease(score, striker, nonStriker)!;
    const updated = scoreBall(score, delivery);

    if (delivery.wicket) {
      striker = updated.wickets + 1;
    } else {
      // The compulsory wide/no-ball penalty does not involve changing ends.
      const runningRuns = delivery.batRuns + delivery.extras - Number(!legal);
      if (runningRuns % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
    if (legal && updated.legalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    const ball: Ball = {
      type: 'ball', matchId: 'demo', seq, innings: score.innings, over,
      batter, bowler, ...delivery, legal, score: updated, recordedAt: Date.now(),
    };
    await client.query(`INSERT INTO balls (match_id, seq, payload) VALUES ('demo', $1, $2)`, [seq, ball]);
    await settle(client, ball);
    await client.query(`
      UPDATE matches SET seq = $1, score = $2, striker = $3, non_striker = $4,
        next_due_at = clock_timestamp() + interval '2500 milliseconds'
      WHERE id = 'demo'
    `, [seq, updated, striker, nonStriker]);
    await client.query('COMMIT');
    markCommit(ball, started, acquired);
    return ball;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function snapshot(pool: Pool): Promise<Array<{ id: 'demo'; seq: number; score: Score; recent: Ball[] }>> {
  const result = await pool.query<{ id: 'demo'; seq: number; score: Score; recent: Ball[] }>(`
    SELECT m.id, m.seq, m.score, COALESCE((
      SELECT jsonb_agg(recent.payload ORDER BY recent.seq)
      FROM (
        SELECT b.seq, b.payload FROM balls b
        WHERE b.match_id = m.id AND b.seq <= m.seq
        ORDER BY b.seq DESC LIMIT 24
      ) recent
    ), '[]'::jsonb) AS recent
    FROM matches m WHERE m.id = 'demo'
  `);
  return result.rows;
}
