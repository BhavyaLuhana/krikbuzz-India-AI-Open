import 'dotenv/config';
import { Client } from 'pg';
import { verify } from 'argon2';
import { hashPassword } from './auth.js';

function readPassword(key: 'SEED_FAN_PASSWORD' | 'SEED_ADMIN_PASSWORD'): string {
  const value = process.env[key];
  if (!value || value.length < 8 || value.length > 128 ||
      /^(replace[_ -]|change[_ -]?me|your[_ -]|password$|<)/i.test(value.trim())) {
    throw new Error(`${key} must contain a non-placeholder password of 8–128 characters`);
  }
  return value;
}

async function seed(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const fanPassword = readPassword('SEED_FAN_PASSWORD');
  const adminPassword = readPassword('SEED_ADMIN_PASSWORD');
  if (fanPassword === adminPassword) throw new Error('Seed passwords must differ');

  const users = [
    { email: 'fan@krikbuzz.test', name: 'Krikbuzz Fan', role: 'fan', password: fanPassword },
    { email: 'admin@krikbuzz.test', name: 'Krikbuzz Admin', role: 'admin', password: adminPassword },
  ];
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('BEGIN');
    for (const user of users) {
      const passwordHash = await hashPassword(user.password);
      await client.query(
        'INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING',
        [user.email, user.name, user.role, passwordHash],
      );
      const result = await client.query<{ role: string; password_hash: string }>(
        'SELECT role, password_hash FROM users WHERE email = $1 FOR UPDATE', [user.email],
      );
      const existing = result.rows[0];
      if (!existing || existing.role !== user.role || !(await verify(existing.password_hash, user.password))) {
        throw new Error(`Existing seed account does not match expected role or password: ${user.email}`);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Seed failed');
  process.exitCode = 1;
});
