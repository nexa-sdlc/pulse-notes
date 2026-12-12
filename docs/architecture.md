# Architecture

```
 browser ──► app container (:3000, host :5450) ──► Postgres 16 (db, volume pulse-pg)
              Fastify API  /api/*, /health
              + the built web app (static files)
```

## Parts

| Folder | What | Notes |
|---|---|---|
| `web/` | React 19 + Vite + TypeScript, plain CSS (light / dark) | `src/App.tsx` (list, add form, filters, header), `src/NoteItem.tsx` (one note, edit mode), `src/api.ts` (fetch client) |
| `api/` | Node 22 + Fastify 5 + zod | `src/app.ts` (routes, validation, errors), `src/server.ts` (start-up), `src/store.ts` (the `NoteStore` interface + `MemoryNoteStore`), `src/pg-store.ts` (`PgNoteStore`), `src/db/` (Drizzle schema + client), `src/import-json.ts` |
| `drizzle/` | SQL migrations made by drizzle-kit from `api/src/db/schema.ts` | applied by the API on every start (applied ones are skipped) |
| `e2e/` | Playwright Test specs; `@smoke` = post-deploy subset | `fixtures.ts` gives each test unique titles and deletes its notes |
| `deploy/` | Compose file, deploy / smoke / rollback scripts, the host deploy hook | see [adr-deploy-hook.md](./adr-deploy-hook.md) |
| `scripts/` | `check.sh` (gate), `check-full.sh`, `integration.sh`, `e2e.sh` | |

The API serves the built web app from `WEB_DIR` (in the image) or `web/dist`, so production is one container plus
Postgres. In development Vite serves the web app and proxies `/api` and `/health` to the API.

## Data

One table, `notes`:

| Column | Type | Notes |
|---|---|---|
| `id` | uuid, primary key | `gen_random_uuid()` |
| `title` | text | 1–120 characters (validated by the API) |
| `body` | text, default `''` | up to 2000 characters |
| `done` | boolean, default false | |
| `created_at`, `updated_at` | timestamptz | `updated_at` changes on every update |

The list is ordered by `created_at`, then `id`. Start-up order: wait for Postgres (up to `DB_WAIT_MS`, 60 s) → apply
migrations → one-time import of `$DATA_DIR/notes.json` (the store before Postgres; only into an empty table, then the
file is renamed `notes.json.imported`) → listen.

Configuration (env): `DATABASE_URL` or the libpq variables (`PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`),
`PORT` (3000), `DATA_DIR` (`./data`), `WEB_DIR`, `MIGRATIONS_DIR`, `APP_COMMIT` (reported by `/health`).

## Tests

| Layer | Where | Runs against | Report |
|---|---|---|---|
| unit | `api/test/*.test.ts`, `web/src/*.test.tsx`, `deploy/hook/*.test.mjs` | `MemoryNoteStore`, jsdom with a fake `fetch`, the hook with fake operations | `reports/unit.xml` |
| integration | `api/test/integration/*.int.test.ts` | real Postgres (`DATABASE_URL` / `PG*`); every test starts with an empty table | `reports/integration.xml` |
| e2e | `e2e/*.spec.ts` | a running app at `BASE_URL` (default `http://localhost:3000`) | `reports/e2e.xml`, failures in `test-results/` |

`api/test/store-contract.ts` is one suite that runs against both stores, so the in-memory fake used by unit tests cannot
drift from Postgres.

## How Nexa uses this repo (`nexa.yaml`)

| Capability | Mode | How it runs |
|---|---|---|
| setup | | `pnpm install --frozen-lockfile` |
| build / lint / typecheck | standard | `pnpm run build` / `lint` / `typecheck` |
| unit | standard | `pnpm test` → `reports/unit.xml` |
| integration | standard | service `postgres` (postgres:16-alpine), `PGHOST=postgres … pnpm test:integration` → `reports/integration.xml` |
| e2e | standard | Nexa starts `pnpm start:e2e` (build + API with the `postgres` service), waits for `/health` on :3000, runs `pnpm e2e` → `reports/e2e.xml`. `@smoke` is the post-deploy subset |
| docs | standard | this folder; `sync: advisory` (to become `required` after NX-342) |
| migrations | standard | drizzle, `drizzle/`; any change there trips Nexa's `schema_migration` gate |
| deploy | project route | `command`: `./deploy/nexa-deploy.sh` → host deploy hook → `deploy/deploy.sh --sha <merge sha>` → smoke |

Playwright is pinned to the version in the `nexa-runner` image (1.65.0), because that image ships only that Chromium.
Bump both together.
