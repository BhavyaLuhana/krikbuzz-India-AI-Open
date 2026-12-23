import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

async function migrate(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl?.trim()) {
    throw new Error('DATABASE_URL is required');
  }

  // Both src/ and dist/ are directly below the project root.
  const sql = await readFile(new URL('../db/001.sql', import.meta.url), 'utf8');
  const client = new pg.Client({ connectionString: databaseUrl });

  try {
    await client.connect();
    await client.query(sql);
    console.log('Applied db/001.sql');
  } finally {
    await client.end();
  }
}

migrate().catch((error: unknown) => {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
});
