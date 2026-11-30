import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createDb, runMigrations, waitForDb, type Db } from '../../src/db/client.js';

/**
 * A real Postgres for one test file: DATABASE_URL (nexa.yaml service `postgres`, or scripts/integration.sh locally).
 * Migrations are applied once; every test starts with an empty `notes` table.
 */
export function useDatabase(): { db: () => Db } {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set: run `bash scripts/integration.sh` or set it to a test database');
  const { db, pool } = createDb(url);

  beforeAll(async () => {
    await waitForDb(pool, 60_000);
    await runMigrations(db);
  });
  beforeEach(async () => {
    await db.execute(sql`truncate table notes`);
  });
  afterAll(async () => {
    await pool.end();
  });
  return { db: () => db };
}
