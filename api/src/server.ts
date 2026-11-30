import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { buildApp } from './app.js';
import { createDb, databaseConfigured, runMigrations, waitForDb } from './db/client.js';
import { importLegacyJson } from './import-json.js';
import { PgNoteStore } from './pg-store.js';

if (!databaseConfigured()) {
  console.error('Set DATABASE_URL (e.g. postgres://postgres:test@localhost:5432/pulse) or the libpq PGHOST/PGUSER/... variables');
  process.exit(1);
}

const webDir = process.env.WEB_DIR ?? fileURLToPath(new URL('../../web/dist', import.meta.url));
const dataDir = process.env.DATA_DIR ?? './data';
const port = Number(process.env.PORT ?? 3000);

const { db, pool } = createDb();
await waitForDb(pool, Number(process.env.DB_WAIT_MS ?? 60_000));
await runMigrations(db);
const imported = await importLegacyJson(db, dataDir);
if (imported > 0) console.log(`imported ${imported} note(s) from ${dataDir}/notes.json`);

const app = await buildApp({
  store: new PgNoteStore(db),
  commit: process.env.APP_COMMIT ?? 'dev',
  webDir: existsSync(webDir) ? webDir : undefined,
});

const shutdown = async () => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());

await app.listen({ host: '0.0.0.0', port });
console.log(`pulse-notes api listening on :${port}`);
