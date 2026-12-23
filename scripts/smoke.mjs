import 'dotenv/config';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import pg from 'pg';
import { createApp } from '../dist/app.js';

// Exercise the seeded database without printing credentials or saving tokens.
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const server = createApp(pool, process.env.JWT_SECRET).listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const health = await fetch(base + '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  for (const role of ['fan', 'admin']) {
    const login = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: role + '@krikbuzz.test',
        password: process.env['SEED_' + role.toUpperCase() + '_PASSWORD'],
      }),
    });
    assert.equal(login.status, 200);
    const { token, user } = await login.json();
    assert.equal(user.role, role);
    const simulate = await fetch(base + '/api/matches/unknown/simulate', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token },
    });
    assert.equal(simulate.status, role === 'fan' ? 403 : 404);
    console.log(role, 'login', login.status, 'simulate', simulate.status);
  }
} finally {
  server.close();
  await pool.end();
}
