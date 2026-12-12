import { asc, eq, sql } from 'drizzle-orm';
import type { Db } from './db/client.js';
import { notes, type NoteRow } from './db/schema.js';
import type { Note, NoteInput, NotePatch, NoteStore } from './store.js';

const toNote = (r: NoteRow): Note => ({
  id: r.id,
  title: r.title,
  body: r.body,
  done: r.done,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** Notes in Postgres (table `notes`, see ./db/schema.ts). */
export class PgNoteStore implements NoteStore {
  constructor(private readonly db: Db) {}

  async list(): Promise<Note[]> {
    const rows = await this.db.select().from(notes).orderBy(asc(notes.createdAt), asc(notes.id));
    return rows.map(toNote);
  }

  async create(input: NoteInput): Promise<Note> {
    const [row] = await this.db.insert(notes).values(input).returning();
    return toNote(row!);
  }

  async update(id: string, patch: NotePatch): Promise<Note | undefined> {
    const [row] = await this.db
      .update(notes)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(eq(notes.id, id))
      .returning();
    return row ? toNote(row) : undefined;
  }

  async remove(id: string): Promise<boolean> {
    const rows = await this.db.delete(notes).where(eq(notes.id, id)).returning({ id: notes.id });
    return rows.length > 0;
  }
}
