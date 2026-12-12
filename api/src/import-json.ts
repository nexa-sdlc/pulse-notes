import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { Db } from './db/client.js';
import { notes } from './db/schema.js';
import type { Note } from './store.js';

/**
 * One-time move from the old JSON store (`$DATA_DIR/notes.json`, before Postgres) into the `notes` table.
 * Runs only when the table is empty and the file exists; keeps ids and timestamps, then renames the file to
 * `notes.json.imported` so it never runs twice. Returns how many notes were imported.
 */
export async function importLegacyJson(db: Db, dataDir: string): Promise<number> {
  const file = join(dataDir, 'notes.json');
  let legacy: Note[];
  try {
    legacy = JSON.parse(await readFile(file, 'utf8')) as Note[];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw err;
  }
  const [{ count } = { count: 0 }] = await db.select({ count: sql<number>`count(*)::int` }).from(notes);
  if (count > 0) return 0;
  if (legacy.length > 0) {
    await db.insert(notes).values(
      legacy.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body ?? '',
        done: Boolean(n.done),
        createdAt: new Date(n.createdAt),
        updatedAt: new Date(n.updatedAt),
      })),
    );
  }
  await rename(file, `${file}.imported`);
  return legacy.length;
}
