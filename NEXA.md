# NEXA.md

> Read this first. Keep it short and true. Details: [docs/README.md](docs/README.md), [docs/architecture.md](docs/architecture.md).

## The repo

A small notes / todo app: `web/` (React 19 + Vite), `api/` (Fastify 5 + zod), Postgres 16 through Drizzle
(`api/src/db/schema.ts`, migrations in `drizzle/`), Playwright e2e in `e2e/`, deploy scripts in `deploy/`.
pnpm workspace (`api`, `web`); Node 22; pnpm 11.

## Before you say a change is done

- `pnpm check` must pass: typecheck, lint, unit tests, build. It needs no database.
- If you changed the API or the database: the integration suite (`pnpm test:integration` with `DATABASE_URL` or `PG*`
  set; locally `bash scripts/integration.sh`).
- If you changed the UI: the e2e suite (`pnpm e2e` against a running app; locally `bash scripts/e2e.sh`).
- New behaviour gets a test at the lowest layer that can prove it: unit (`api/test`, `web/src/*.test.tsx`), then
  integration (`api/test/integration`), then e2e (`e2e/`). A bug fix gets a regression test.
- If behaviour, the API or the setup changed, update `docs/` in the same change.

## Conventions

- TypeScript strict; ES modules; in `api/` import local files with the `.js` extension.
- Validate every request body with zod in `api/src/app.ts`; errors are JSON (`invalid_request`, `not_found`,
  `internal_error`), see `docs/api.md`.
- The UI is accessible by role and label: every control has a visible label or an `aria-label`. The tests find elements
  that way, so keep labels stable or update the tests with them.
- Plain CSS in `web/src/styles.css` with the existing variables; light and dark both work.
- A store change goes into the `NoteStore` interface, `MemoryNoteStore` and `PgNoteStore` together;
  `api/test/store-contract.ts` checks both.
- Database: change `api/src/db/schema.ts`, run `pnpm db:generate`, commit the new SQL file and `drizzle/meta/`.
  Migrations are additive; never edit or delete one that exists.
- e2e tests use the `unique()` fixture for titles and must not depend on other notes existing (they also run against
  the deployed test bed). Tag a test `@smoke` only if it is safe and fast after every deploy.
- Conventional commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), small pull requests against `main`.

## Do not touch without a human

- `deploy/**` (what the host runs; protected in `nexa.yaml`), `drizzle/` files that already exist, `.env*`.
- The `@playwright/test` version: it must equal the Playwright in the nexa-runner image.
- This repo is public: never commit a secret.
