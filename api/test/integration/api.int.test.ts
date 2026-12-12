import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { runMigrations } from '../../src/db/client.js';
import { importLegacyJson } from '../../src/import-json.js';
import { PgNoteStore } from '../../src/pg-store.js';
import { useDatabase } from './db.js';

const { db } = useDatabase();
let app: FastifyInstance;

beforeEach(async () => {
  app = await buildApp({ store: new PgNoteStore(db()), commit: 'int' });
});
afterEach(async () => {
  await app.close();
});

describe('HTTP API on Postgres', () => {
  it('runs a full create, list, patch, delete round trip', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/notes', payload: { title: 'Ship it', body: 'today' } });
    expect(created.statusCode).toBe(201);
    const note = created.json<{ id: string }>();

    expect((await app.inject('/api/notes')).json()).toEqual([created.json()]);

    const patched = await app.inject({ method: 'PATCH', url: `/api/notes/${note.id}`, payload: { done: true } });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ id: note.id, title: 'Ship it', body: 'today', done: true });

    expect((await app.inject({ method: 'DELETE', url: `/api/notes/${note.id}` })).statusCode).toBe(204);
    expect((await app.inject('/api/notes')).json()).toEqual([]);
  });

  it('keeps every note under concurrent creates', async () => {
    const titles = Array.from({ length: 20 }, (_, i) => `n${i}`);
    const results = await Promise.all(
      titles.map((title) => app.inject({ method: 'POST', url: '/api/notes', payload: { title } })),
    );
    expect(results.every((r) => r.statusCode === 201)).toBe(true);
    const listed = (await app.inject('/api/notes')).json<{ title: string }[]>();
    expect(listed.map((n) => n.title).sort()).toEqual([...titles].sort());
  });

  it('answers 404 for an unknown id and 400 for invalid input', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    expect((await app.inject({ method: 'PATCH', url: `/api/notes/${id}`, payload: { done: true } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/notes', payload: { title: 'x'.repeat(121) } })).statusCode).toBe(400);
  });
});

describe('migrations', () => {
  it('are idempotent: running them again changes nothing', async () => {
    await app.inject({ method: 'POST', url: '/api/notes', payload: { title: 'survives' } });
    await runMigrations(db());
    const applied = await db().execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    expect(applied.rows[0]).toEqual({ n: 1 });
    expect((await app.inject('/api/notes')).json()).toHaveLength(1);
  });
});

describe('one-time import of the old JSON store', () => {
  let dir: string;
  const legacy = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'From the JSON era',
      body: 'kept',
      done: true,
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-02T10:00:00.000Z',
    },
  ];
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pulse-import-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('imports notes with their ids and timestamps, then renames the file', async () => {
    await writeFile(join(dir, 'notes.json'), JSON.stringify(legacy));
    expect(await importLegacyJson(db(), dir)).toBe(1);
    expect((await app.inject('/api/notes')).json()).toEqual(legacy);
    expect(await readdir(dir)).toEqual(['notes.json.imported']);
    expect(await importLegacyJson(db(), dir)).toBe(0);
  });

  it('does nothing when the table already has notes', async () => {
    await app.inject({ method: 'POST', url: '/api/notes', payload: { title: 'new world' } });
    await writeFile(join(dir, 'notes.json'), JSON.stringify(legacy));
    expect(await importLegacyJson(db(), dir)).toBe(0);
    expect(await readdir(dir)).toEqual(['notes.json']);
  });

  it('does nothing without a notes.json', async () => {
    expect(await importLegacyJson(db(), dir)).toBe(0);
  });
});
