import { Router, type RequestHandler } from 'express';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { Pool } from 'pg';
import { locallyBlocked, safeDisplayName } from './names.js';

type User = {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
};

type UserWithPassword = User & { password_hash: string };

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

function readCredentials(body: unknown): { email: string; password: string } | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  if (!('email' in body) || typeof body.email !== 'string') return null;
  if (!('password' in body) || typeof body.password !== 'string') return null;

  const email = body.email.trim().toLowerCase();
  const password = body.password;
  if (email.length > 254 || !emailPattern.test(email)) return null;
  if (password.length < 8 || password.length > 128) return null;
  return { email, password };
}

function sessionResponse(user: User, jwtSecret: string) {
  const token = jwt.sign({}, jwtSecret, {
    algorithm: 'HS256',
    subject: user.id,
    expiresIn: '24h',
  });
  return { token, user: { ...user, name: safeDisplayName(user.name) } };
}

export function authRouter(pool: Pool, jwtSecret: string): Router {
  const router = Router();

  router.post('/signup', async (req, res) => {
    const body: unknown = req.body;
    const credentials = readCredentials(body);
    const name = typeof body === 'object' && body !== null &&
      'name' in body && typeof body.name === 'string' ? body.name.trim() : '';

    if (!credentials || name.length < 1 || name.length > 80) {
      res.status(400).json({ error: 'Invalid email, password or name' });
      return;
    }

    if (locallyBlocked(name)) {
      res.status(422).json({ error: 'Display name blocked' });
      return;
    }

    const passwordHash = await hashPassword(credentials.password);
    const result = await pool.query<User>(
      `INSERT INTO users (email, name, password_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING
       RETURNING id, email, name, role`,
      [credentials.email, name, passwordHash],
    );

    const user = result.rows[0];
    if (!user) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }

    res.status(201).json(sessionResponse(user, jwtSecret));
  });

  router.post('/login', async (req, res) => {
    const credentials = readCredentials(req.body);
    if (!credentials) {
      res.status(400).json({ error: 'Invalid email or password' });
      return;
    }

    const result = await pool.query<UserWithPassword>(
      'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
      [credentials.email],
    );
    const row = result.rows[0];
    if (!row || !(await argon2.verify(row.password_hash, credentials.password))) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const user: User = { id: row.id, email: row.email, name: row.name, role: row.role };
    res.status(200).json(sessionResponse(user, jwtSecret));
  });

  return router;
}

export function requireAuth(pool: Pool, jwtSecret: string): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer\s+(\S+)$/i.exec(req.get('Authorization') ?? '')?.[1];
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    let claims: string | jwt.JwtPayload;
    try {
      claims = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
      return;
    }

    if (typeof claims === 'string' || typeof claims.exp !== 'number' ||
        typeof claims.sub !== 'string' || !uuidPattern.test(claims.sub)) {
      res.status(401).json({ error: 'Invalid token' });
      return;
    }

    const result = await pool.query<User>(
      'SELECT id, email, name, role FROM users WHERE id = $1',
      [claims.sub],
    );
    const user = result.rows[0];
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    res.locals.user = user;
    next();
  };
}

export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (!res.locals.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (res.locals.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  next();
};
