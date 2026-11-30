import { fileURLToPath } from 'node:url';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;

/** The repo's `drizzle/` folder (from api/src or api/dist). The Docker image sets MIGRATIONS_DIR instead. */
export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../../../drizzle', import.meta.url));

export function createDb(connectionString: string): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString, max: 10 });
  return { db: drizzle(pool, { schema }), pool };
}

/** Waits until Postgres answers `select 1` (it may still be starting), up to `timeoutMs`. */
export async function waitForDb(pool: pg.Pool, timeoutMs = 60_000, intervalMs = 1_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      await pool.query('select 1');
      return;
    } catch (err) {
      if (Date.now() >= end) throw new Error(`database not reachable after ${timeoutMs} ms: ${(err as Error).message}`);
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }
}

/** Applies every pending migration in `dir`. Safe to run on every start: applied ones are skipped. */
export async function runMigrations(db: Db, dir = process.env.MIGRATIONS_DIR ?? DEFAULT_MIGRATIONS_DIR): Promise<void> {
  await migrate(db, { migrationsFolder: dir });
}
