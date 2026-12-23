// Optional integration test. Use a private schema on local Postgres only.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import pg from 'pg';
import { advance, snapshot } from '../dist/engine.js';

const connectionString = process.env.DATABASE_URL;
assert(['localhost','127.0.0.1'].includes(new URL(connectionString).hostname));
const schema = 'test_' + randomUUID().replaceAll('-', '');
const admin = new pg.Client({connectionString});
const pool = new pg.Pool({connectionString, options: '-c search_path=' + schema});
await admin.connect();
let created = false;
try {
  await admin.query('CREATE SCHEMA ' + schema);
  created = true;
  await pool.query(await readFile('db/002.sql','utf8'));
  const ticks = await Promise.all(Array.from({length: 10}, () => advance(pool)));
  assert.equal(ticks.filter(Boolean).length, 1);
  const writes = await Promise.all(Array.from({length: 20}, () => advance(pool, true)));
  assert.deepEqual(writes.map(b => b.seq).sort((a,b) => a-b), Array.from({length:20}, (_,i) => i+2));
  const [match] = await snapshot(pool);
  assert.equal(match.seq, 21);
  assert.deepEqual(match.score,match.recent.at(-1).score);
  console.log('10 simultaneous ticks produced one ball. 20 forced writes committed sequences 2–21.');
} finally {
  await pool.end();
  try {
    if (created) {
      await admin.query('DROP TABLE IF EXISTS ' + schema + '.balls, ' + schema + '.matches');
      await admin.query('DROP SCHEMA ' + schema);
    }
  } finally {
    await admin.end();
  }
}
