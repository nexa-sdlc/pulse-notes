import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createDb, databaseConfigured, runMigrations, waitForDb, type Db } from '../../src/db/client.js';

/**
 * A real Postgres for one test file: DATABASE_URL (nexa.yaml service `postgres`, or scripts/integration.sh locally).
 * Migrations are applied once; every test starts with an empty `notes` table.
 */
export function useDatabase(): { db: () => Db } {
  if (!databaseConfigured())
    throw new Error('No database: run `bash scripts/integration.sh`, or set DATABASE_URL or PGHOST/PGUSER/... to a test database');
  const { db, pool } = createDb();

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
