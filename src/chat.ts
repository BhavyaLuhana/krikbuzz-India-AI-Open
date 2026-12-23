import { Router } from 'express';
import type { Pool } from 'pg';
import { requireAuth } from './auth.js';
import { moderate } from './ai.js';

const windowMs = 10_000;
const maxSubmissions = 5;
const maxTextLength = 500;

export class ChatLimiter {
  private readonly submissions = new Map<string, number[]>();
  private nextCleanup = 0;

  allow(userId: string, now: number): boolean {
    const cutoff = now - windowMs;
    if (now >= this.nextCleanup) {
      for (const [id, times] of this.submissions) {
        if (times.every(time => time <= cutoff)) this.submissions.delete(id);
      }
      this.nextCleanup = now + windowMs;
    }

    const times = (this.submissions.get(userId) ?? []).filter(time => time > cutoff);
    if (times.length >= maxSubmissions) return false;

    times.push(now);
    this.submissions.set(userId, times);
    return true;
  }
}

const profanity = /\b(?:fuck(?:er|ers|ing|ed|s)?|motherfuck(?:er|ers|ing)|shit(?:ty|head|heads)?|bitch(?:es)?|asshole(?:s)?|bastard(?:s)?|cunt(?:s)?|dickhead(?:s)?|nigg(?:er|a)s?|faggot(?:s)?|retard(?:ed|s)?)\b/i;
const abuse = /\b(?:kill yourself|go die|you should die|i (?:will|(?:am|'m) going to) kill you|(?:you are|you're) (?:an? )?(?:idiot|moron|stupid|worthless|loser)|kys)\b/i;

function locallyBlocked(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ');
  return profanity.test(normalized) || abuse.test(normalized);
}

type StoredMessage = {
  id: string;
  text: string;
  createdAt: Date;
};

type NamedMessage = StoredMessage & { name: string };

function toMessage(row: NamedMessage) {
  return { id: row.id, name: row.name, text: row.text, createdAt: row.createdAt.toISOString() };
}

export function chat(pool: Pool, secret: string, publish: (frame: object) => void): Router {
  const router = Router();
  const limiter = new ChatLimiter();

  router.get('/chat', async (_req, res) => {
    const result = await pool.query<NamedMessage>(
      `SELECT c.id, u.name, c.text, c.created_at AS "createdAt"
       FROM chats c JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT 50`,
      ['demo'],
    );
    res.json(result.rows.reverse().map(toMessage));
  });

  router.post('/chat', requireAuth(pool, secret), async (req, res) => {
    const user = res.locals.user;
    if (!limiter.allow(user.id, Date.now())) {
      res.status(429).json({ error: 'Too many messages' });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > maxTextLength || text.includes('\0')) {
      res.status(422).json({ error: 'Message must contain 1 to 500 characters' });
      return;
    }

    if (locallyBlocked(text)) {
      res.status(422).json({ error: 'Message blocked' });
      return;
    }

    let decision: Awaited<ReturnType<typeof moderate>>;
    try {
      decision = await moderate(text);
    } catch {
      decision = 'unavailable';
    }
    if (decision === 'block') {
      res.status(422).json({ error: 'Message blocked' });
      return;
    }
    if (decision !== 'allow') {
      res.status(503).json({ error: 'Moderation unavailable' });
      return;
    }

    const result = await pool.query<StoredMessage>(
      `INSERT INTO chats (match_id, user_id, text)
       VALUES ($1, $2, $3)
       RETURNING id, text, created_at AS "createdAt"`,
      ['demo', user.id, text],
    );
    const message = toMessage({ ...result.rows[0], name: user.name });
    publish({ type: 'chat', message });
    res.status(201).json(message);
  });

  return router;
}
