import { describe, expect, it } from 'vitest';
import type { NoteStore } from '../src/store.js';

/**
 * The behaviour every NoteStore must have. Run against MemoryNoteStore (unit, store.test.ts) and PgNoteStore
 * (integration, integration/pg-store.int.test.ts), so the fake used by unit tests cannot drift from Postgres.
 * `fresh` must return an empty store.
 */
export function storeContract(name: string, fresh: () => Promise<NoteStore>): void {
  describe(`${name} store contract`, () => {
    it('starts empty', async () => {
      expect(await (await fresh()).list()).toEqual([]);
    });

    it('creates a note with defaults and ISO timestamps', async () => {
      const store = await fresh();
      const note = await store.create({ title: 'Plan sprint', body: 'Mon 10:00' });
      expect(note).toMatchObject({ title: 'Plan sprint', body: 'Mon 10:00', done: false });
      expect(note.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(new Date(note.createdAt).toISOString()).toBe(note.createdAt);
      expect(note.updatedAt).toBe(note.createdAt);
    });

    it('lists notes oldest first', async () => {
      const store = await fresh();
      const a = await store.create({ title: 'a', body: '' });
      await new Promise((r) => setTimeout(r, 5));
      const b = await store.create({ title: 'b', body: '' });
      expect((await store.list()).map((n) => n.id)).toEqual([a.id, b.id]);
    });

    it('updates only the given fields and bumps updatedAt', async () => {
      const store = await fresh();
      const note = await store.create({ title: 'Old', body: 'keep me' });
      await new Promise((r) => setTimeout(r, 5));
      const updated = await store.update(note.id, { title: 'New', done: true });
      expect(updated).toMatchObject({ id: note.id, title: 'New', body: 'keep me', done: true });
      expect(updated!.createdAt).toBe(note.createdAt);
      expect(updated!.updatedAt > note.updatedAt).toBe(true);
      expect(await store.list()).toEqual([updated]);
    });

    it('returns undefined / false for an unknown id', async () => {
      const store = await fresh();
      const id = '00000000-0000-4000-8000-000000000000';
      expect(await store.update(id, { done: true })).toBeUndefined();
      expect(await store.remove(id)).toBe(false);
    });

    it('removes a note', async () => {
      const store = await fresh();
      const note = await store.create({ title: 'x', body: '' });
      expect(await store.remove(note.id)).toBe(true);
      expect(await store.list()).toEqual([]);
    });
  });
}
