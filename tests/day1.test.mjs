import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import jwt from 'jsonwebtoken';
import { createApp } from '../dist/app.js';

const secret = 'day1-test-secret-with-sufficient-length';
const db = new PGlite();
let server, base;
const credentials = { email: 'Fan@Example.com', password: 'StrongPassword123!', name: 'Fan' };

before(async () => {
  await db.exec(await readFile('db/001.sql', 'utf8'));
  server = createApp(db, secret).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  await db.close();
});
async function request(path, body, bearer) {
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

test('health returns exact response', async () => {
  assert.deepEqual(await request('/api/health'), { status: 200, body: { status: 'ok' } });
});
test('signup ignores injected role and stores a lowercase email with a hash', async () => {
  const result = await request('/api/auth/signup', { ...credentials, role: 'admin' });
  assert.equal(result.status, 201);
  assert.equal(typeof result.body.token, 'string');
  assert.equal(result.body.user.email, 'fan@example.com');
  assert.equal(result.body.user.role, 'fan');
  assert.doesNotMatch(JSON.stringify(result.body), /password_hash|\$argon2/);
  const { rows } = await db.query('SELECT id, email, name, password_hash, role FROM users WHERE email = $1', ['fan@example.com']);
  assert.equal(rows.length, 1);
  assert.match(rows[0].id, /^[0-9a-f-]{36}$/i);
  assert.equal(rows[0].name, credentials.name);
  assert.equal(rows[0].role, 'fan');
  assert.notEqual(rows[0].password_hash, credentials.password);
  assert.equal(result.body.user.id, rows[0].id);
  assert.match(rows[0].password_hash, /^\$argon2id\$/);
});
test('login returns a token without exposing hashes', async () => {
  const account = { ...credentials, email: 'login@example.com' };
  const signup = await request('/api/auth/signup', account);
  const result = await request('/api/auth/login', { email: account.email, password: account.password });
  assert.equal(result.status, 200);
  assert.doesNotMatch(JSON.stringify(result.body), /password_hash|\$argon2/);
  assert.deepEqual(result.body.user, signup.body.user);
  assert.equal(jwt.verify(result.body.token, secret).sub, signup.body.user.id);
});
test('invalid and duplicate signup and wrong credentials', async () => {
  assert.equal((await request('/api/auth/signup', { email: 'invalid', password: '' })).status, 400);
  const account = { ...credentials, email: 'duplicate@example.com' };
  const results = await Promise.all([account.email, account.email.toUpperCase()].map(email =>
    request('/api/auth/signup', { ...account, email })));
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  assert.equal((await request('/api/auth/login', { ...account, password: 'wrong' })).status, 400);
  assert.equal((await request('/api/auth/login', { ...account, password: 'wrong-password' })).status, 401);
});
test('admin simulation enforces authentication and current database role', async () => {
  const path = '/api/matches/unknown/simulate';
  const { body: { token, user: { id: userId } } } =
    await request('/api/auth/signup', { ...credentials, email: 'roles@example.com' });
  assert.equal((await request(path, {})).status, 401);
  assert.equal((await request(path, {}, token)).status, 403);
  assert.equal((await request(path, {}, token + 'x')).status, 401);
  const expired = jwt.sign({}, secret, { subject: userId, expiresIn: -1 });
  assert.equal((await request(path, {}, expired)).status, 401);
  await db.query('UPDATE users SET role = $1 WHERE id = $2', ['admin', userId]);
  assert.equal((await request(path, {}, token)).status, 404);
  await db.query('UPDATE users SET role = $1 WHERE id = $2', ['fan', userId]);
  assert.equal((await request(path, {}, token)).status, 403);
});
