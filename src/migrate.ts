import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

async function migrate(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl?.trim()) {
    throw new Error('DATABASE_URL is required');
  }

  const client = new pg.Client({ connectionString: databaseUrl });

  try {
    await client.connect();
    // Both src/ and dist/ are directly below the project root.
    for (const file of ['001.sql', '002.sql', '003.sql', '004.sql', '005.sql', '006.sql', '007.sql', '008.sql', '009.sql']) {
      const sql = await readFile(new URL(`../db/${file}`, import.meta.url), 'utf8');
      await client.query(sql);
      console.log(`Applied db/${file}`);
    }
  } finally {
    await client.end();
  }
}

migrate().catch((error: unknown) => {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
});
