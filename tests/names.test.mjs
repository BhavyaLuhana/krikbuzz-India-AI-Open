import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../dist/app.js';

const secret = 'names-test-only-secret';
const credentials = (email, name) => ({ email, password: 'StrongPassword123!', name });

test('signup and chat reject abusive names, moderate valid names with message, and rate limit', async t => {
  // Keep provider credentials empty; all Gemini responses below are mocked.
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const previousGoogleKey = process.env.GOOGLE_API_KEY;
  process.env.GEMINI_API_KEY = '';
  process.env.GOOGLE_API_KEY = '';
  t.after(() => {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    if (previousGoogleKey === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = previousGoogleKey;
  });

  const db = new PGlite();
  t.after(() => db.close());
  for (const migration of ['001', '002', '003', '004', '005', '006']) {
    await db.exec(await readFile(`db/${migration}.sql`, 'utf8'));
  }
  const pool = { query: db.query.bind(db), connect: async () => ({ query: db.query.bind(db), release() {} }) };
  const frames = [];
  const server = createApp(pool, secret, () => {}, frame => frames.push(frame)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}`;
  const localFetch = globalThis.fetch;
  const request = (path, body, token) => localFetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const signup = async (email, name) => {
    const response = await request('/api/auth/signup', credentials(email, name));
    return { response, body: await response.json() };
  };
  const chat = (token, text) => request('/api/matches/demo/chat', { text }, token);

  for (const [email, name] of [
    ['abusive-name@example.test', 'You are an idiot'],
    ['hidden-abuse@example.test', 'You are an\u200B idiot'],
  ]) {
    const { response } = await signup(email, name);
    assert.equal(response.status, 422, `signup should reject name ${JSON.stringify(name)}`);
  }

  const { response: signupResponse, body: signupBody } = await signup('normal@example.test', 'Asha Patel');
  assert.equal(signupResponse.status, 201);
  assert.equal(signupBody.user.name, 'Asha Patel');

  // Legacy rows can predate signup validation; chat must still reject their names.
  const { rows: [legacy] } = await db.query(
    "INSERT INTO users(email,name,password_hash) VALUES ('legacy@example.test','You are an idiot','unused') RETURNING id",
  );
  const jwt = (await import('jsonwebtoken')).default;
  const legacyToken = jwt.sign({}, secret, { subject: legacy.id, expiresIn: 60 });
  assert.equal((await chat(legacyToken, 'Good batting today')).status, 422);

  await db.query("INSERT INTO predictions (match_id, innings, \"over\", user_id, bucket, points) VALUES ('demo',1,0,$1,'0-5',10)",[legacy.id]);
  const board = await localFetch(base+'/api/matches/demo/leaderboard');
  assert.equal((await board.json())[0].name,'Cricket Fan');
  let moderationInput = '';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).startsWith('https://generativelanguage.googleapis.com/')) {
      throw new Error('Unexpected non-Gemini network call');
    }
    moderationInput = JSON.parse(options.body).contents[0].parts[0].text;
    return Response.json({ candidates: [{ content: { parts: [{ text: 'ALLOW' }] } }] });
  });
  process.env.GEMINI_API_KEY = 'mock-only';
  const approved = await chat(signupBody.token, 'Nice shot today!');
  assert.equal(approved.status, 201);
  assert.match(moderationInput, /Asha Patel/);
  assert.match(moderationInput, /Nice shot today!/);

  // Every accepted or rejected submission consumes a limiter slot. Use a fresh valid
  // user so the preceding moderation case does not affect the exact boundary.
  const { body: rateUser } = await signup('rate-limit@example.test', 'Ravi Kumar');
  for (let i = 0; i < 5; i++) {
    assert.equal((await chat(rateUser.token, `Message ${i}`)).status, 201);
  }
  assert.equal((await chat(rateUser.token, 'One too many')).status, 429);
  assert.equal(frames.length, 6);
});
