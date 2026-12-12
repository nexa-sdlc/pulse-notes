import { randomUUID } from 'node:crypto';

export interface Note {
  id: string;
  title: string;
  body: string;
  done: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NoteInput = Pick<Note, 'title' | 'body'>;
export type NotePatch = Partial<NoteInput & Pick<Note, 'done'>>;

/** Where notes live. Production uses `PgNoteStore` (./pg-store.ts); unit tests use `MemoryNoteStore`. */
export interface NoteStore {
  /** All notes, oldest first. */
  list(): Promise<Note[]>;
  create(input: NoteInput): Promise<Note>;
  /** The updated note, or undefined when the id is unknown. */
  update(id: string, patch: NotePatch): Promise<Note | undefined>;
  /** true when a note was removed. */
  remove(id: string): Promise<boolean>;
}

/** An in-memory store with the same behaviour as the Postgres one. For unit tests and local experiments. */
export class MemoryNoteStore implements NoteStore {
  private notes: Note[] = [];

  async list(): Promise<Note[]> {
    return this.notes.map((n) => ({ ...n }));
  }

  async create(input: NoteInput): Promise<Note> {
    const now = new Date().toISOString();
    const note: Note = { id: randomUUID(), ...input, done: false, createdAt: now, updatedAt: now };
    this.notes.push(note);
    return { ...note };
  }

  async update(id: string, patch: NotePatch): Promise<Note | undefined> {
    const note = this.notes.find((n) => n.id === id);
    if (!note) return undefined;
    Object.assign(note, patch, { updatedAt: new Date().toISOString() });
    return { ...note };
  }

  async remove(id: string): Promise<boolean> {
    const i = this.notes.findIndex((n) => n.id === id);
    if (i < 0) return false;
    this.notes.splice(i, 1);
    return true;
  }
}
