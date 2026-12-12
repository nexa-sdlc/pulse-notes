# Plan: harden pulse-notes as Nexa's test bed (L1 → L3, L4-ready)

> Status: **approved by the Conductor, 2026-11-30** (decisions in §7). Nexa-Testbed.
> Branch: `feat/testbed-hardening` from `origin/main` @ `4b21cd2`.

## 1. Where the repo is today

`origin/main` (`4b21cd2`) = the original app (`f9da9ed`) + NX-100 spike files (`spike/*.txt`) + the NX-152 onboarding
merge (`nexa.yaml`, `NEXA.md`). The local clone was on `f9da9ed` until I fetched.

The app: `web/` React 19 + Vite, `api/` Fastify 5 + zod, notes in one JSON file (`api/src/store.ts`), one Dockerfile,
`deploy/` Compose project `pulse-testbed` on host :5450, `e2e/smoke.mjs` (plain Playwright script, not a test runner),
`scripts/check.sh` (install, typecheck, lint, test, build).

**Readiness now: L1 (Onboarded).** Evidence: NX-152 live run in `nexa/docs/backlog/plans/NX-152-onboarding-pr.md:126-135`
(setup, build, lint, typecheck, unit passed). Rules from `packages/shared/src/nexa-yaml/readiness.ts:79-92`.

| Capability | Declared in `nexa.yaml` | Why it stops a level |
|---|---|---|
| build, lint, typecheck | standard, pass | — (L1 met) |
| unit | **custom** (`pnpm run test`, no JUnit) | L2 needs `standard` = JUnit report (`schema.ts` `report_required`) |
| integration | **not declared** → `none` | L2 needs `standard`; there is no DB, nothing to integrate with |
| e2e | **none** (smoke is a post-deploy script) | L3 needs `standard` Playwright + `app.start/url` + JUnit |
| docs | **none** (no `docs/`) | L3 needs `standard` + `path` |
| migrations | none | not a level requirement, but M3–M5 need a `schema_migration` gate to exercise |
| deploy | none | L4 is the project route's job (deploy mode + sanity) plus a probed smoke |

## 2. Target

**L3 (Verified), probed, with everything L4 needs from the repo side.** L4 itself also needs (a) the project route with
`deploy.mode: command` and `sanity.enabled`, and (b) the probe to record `smoke` — today no probe code sets
`ProbeResults.smoke` (grep of `apps/worker/src/probe/` finds none), so `smoke_missing` will block L4 until Nexa adds it.
Those are Nexa items, not repo work.

## 3. What I'd add (in commit order)

### C1 · Docs (`docs/`)
- `docs/README.md` (what the app is, how to run, test, deploy), `docs/architecture.md` (web ↔ api ↔ Postgres, deploy
  topology, the `nexa.yaml` capabilities and how each is run), `docs/api.md` (endpoints, errors).
- Fill the TODOs in `NEXA.md` (conventions, testing, do-not-touch) so agents get real guidance.
- `nexa.yaml`: `docs: { mode: standard, path: docs/, sync: required }` (see Q4).

### C2 · Postgres + a real migration tool
- Replace the JSON file store with **Postgres 16** through **Drizzle ORM + drizzle-kit** (pure JS, no engine download;
  the Nexa drafter already detects it, `analyze.ts:1019`). Migrations as SQL files in `drizzle/` at the root,
  `drizzle.config.ts` at the root, first migration `0000_notes.sql` (the current `Note` shape, same fields).
- The API keeps the **same routes, payloads and status codes**; `NoteStore` becomes an interface with one Postgres
  implementation. `DATABASE_URL` is required; the server runs pending migrations on start (`migrate()`), retrying the
  connection for up to 60 s.
- One-time import: on start, if the table is empty and `$DATA_DIR/notes.json` exists, import it and rename the file to
  `notes.json.imported`. Keeps the notes in the running test bed's volume when it is next deployed (see R5).
- `nexa.yaml`: `migrations: { mode: standard, tool: drizzle, path: drizzle }`; `protected` stays.

### C3 · Unit tests: standard (JUnit)
- Root `vitest.config.ts` with `projects` (api unit, web) so one command writes one report:
  `pnpm test` → `vitest run --reporter=default --reporter=junit --outputFile.junit=reports/unit.xml`.
- api unit tests run against an in-memory `NoteStore` fake; no DB needed (spec §3: unit has no external services).
- Add a few missing unit cases (store contract, error handler, edit/cancel in `NoteItem`).

### C4 · Integration tests: standard, with `services`
- `api/test/integration/*.int.test.ts`: the HTTP API against a **real Postgres** (migrations applied, each test in its own
  schema or truncated tables): CRUD round trip, migrations idempotent, concurrent creates, JSON import.
- `pnpm test:integration` → vitest project `integration`, JUnit `reports/integration.xml`, reads `DATABASE_URL`.
- `nexa.yaml`: `services.postgres: { image: postgres:16-alpine, env: { POSTGRES_PASSWORD: test, POSTGRES_DB: pulse },
  port: 5432 }`; `integration: { mode: standard, needs: [postgres], command: ..., report: ... }` with
  `DATABASE_URL=postgres://postgres:test@postgres:5432/pulse` (probe services are reached as `<name>:<port>`,
  `apps/worker/src/probe/engine.ts:453-456`).
- Locally: `scripts/integration.sh` starts a throwaway `pndev-int` Postgres (random host port), runs the suite,
  `down -v` always. **Not Testcontainers:** the Nexa run/probe containers have no Docker socket, so Testcontainers could
  never be `standard` there.

### C5 · E2E: Playwright Test + `@smoke`
- Move to `@playwright/test`: `playwright.config.ts` (`baseURL` from `BASE_URL`, default `http://localhost:3000`;
  JUnit `reports/e2e.xml`; screenshots/trace on failure in `test-results/`; Chromium only).
- Specs: `e2e/notes.spec.ts` (create, edit, toggle, filter, delete, validation, error-retry), `e2e/health.spec.ts`.
  The current smoke flow + health become tests tagged **`@smoke`**.
- **Pin Playwright to the runner's version, 1.65.0** (`nexa/apps/runner/package.json:28`): the runner image ships only
  that Chromium under `/ms-playwright`; with today's 1.56.1 the browser would not be found in a probe/evidence run.
- `nexa.yaml`: `e2e: { mode: standard, framework: playwright, command: pnpm exec playwright test,
  report: { format: junit, path: reports/e2e.xml }, app: { start: pnpm start:e2e, url: http://localhost:3000,
  ready_path: /health }, smoke_tag: "@smoke" }`. `start:e2e` = run migrations + `node api/dist/server.js` (serves the
  built web), using the `postgres` service.
- `e2e/smoke.mjs` is removed; `pnpm smoke` and `deploy/smoke.sh` run `playwright test --grep @smoke` with `BASE_URL`.

### C6 · Deploy for Nexa's `command` mode + smoke, idempotent
- `deploy/docker-compose.yml`: add a `db` service (postgres:16-alpine, volume `pulse-pg`), app gets `DATABASE_URL`;
  keep the existing `pulse-data` volume mounted for the one-time import. Project name and port become variables
  (`PULSE_PROJECT`, default `pulse-testbed`; `PULSE_PORT`, default `5450`) so I can test on my own `pndev-*` project
  and port and never touch :5450.
- `deploy/deploy.sh [--sha <sha>]`: builds the image tagged `pulse-notes:<sha>` from a detached worktree of that SHA
  (skips the build when the tag exists), `up -d --wait`, then runs `deploy/smoke.sh`. Same SHA twice = no rebuild, same
  result. Without args it deploys `HEAD` (today's behaviour). `rollback.sh <ref>` becomes `deploy.sh --sha <ref>`.
- `deploy/smoke.sh [url]`: `/health` must say `ok` **and** report the expected `commit` (when `EXPECT_COMMIT` is set),
  then the `@smoke` Playwright subset. Read-only against the app apart from the note it creates and deletes.
- **`deploy/nexa-deploy.sh`** — the entry for Nexa's `command` mode. See R1: the run container cannot run Docker, so this
  script calls a host-side **deploy hook** and waits for its result. The hook (`deploy/hook/server.mjs`, Node, no deps)
  listens on `127.0.0.1:5451`, requires a bearer token (the step-scoped deploy secret), accepts one deploy at a time,
  runs `deploy.sh --sha <sha>` in the test-bed clone and streams the log back. Which way to go is Q1.

### C7 · Gate + metadata
- `scripts/check.sh` unchanged in spirit (no Docker): install, typecheck, lint, unit (JUnit), build. New
  `scripts/check-full.sh` adds integration + e2e with throwaway `pndev-*` containers.
- `.gitignore`: `reports/`, `playwright-report/`. `.dockerignore`: keep `drizzle/` in the image.
- `nexa.yaml` rewritten by hand (no "guess" comments), `NEXA.md` completed, README/CONTRIBUTING point at `docs/`.

## 4. Compatibility with Nexa's scripts and tasks

| What Nexa relies on | Where | Kept? |
|---|---|---|
| Repo `nexa-sdlc/pulse-notes`, public, default branch `main`, `nexa/check` required + `enforce_admins` | `nx100-live.mjs:9,99`, `nx112-live.mjs:10` | Yes, untouched |
| `nexa.yaml` `project: pulse` | `nx141-live.mjs:34`, `nx152-live.mjs:43` | Yes |
| A `nexa.yaml` already on `main` → nx152 only probes, opens no PR | `nx152-live.mjs:224` | Yes (still present) |
| PULSE-1 "Show a note count in the header" (`<h1>Pulse Notes</h1>` in `web/src/App.tsx`) | `nx332-live.mjs:14,309` | Yes. **I will not add a count, a search box (`nx331-live.mjs:345`) or other features tasks ask for.** |
| `pnpm install --frozen-lockfile` as setup; pnpm 11.28.10 | `nexa.yaml`, runner `PNPM_VERSION` | Yes |
| e2e is `none` today | `nexa.yaml` (`f576975`) | **Changes** → standard; probes now start Chromium + Postgres |

Risks:
- **R1 · `command` deploy cannot reach Docker.** ADR-010 §3 runs the command in a `nexa-runner` container with only the
  deploy secret; the image has no Docker CLI and runs `--read-only`, `--cap-drop ALL`. A repo script cannot run
  `docker compose` there. The hook (C6) needs the deploy container to reach `host.docker.internal:5451` — under NX-337's
  egress allow-list that host must be allowed for the deploy step. (Unverified that Docker Desktop forwards
  `host.docker.internal` to a 127.0.0.1 listener; I'd prove it on my own port.) NX-532 is not built, so its env contract
  is open: I'd read `NEXA_DEPLOY_SHA` (fallback `git rev-parse HEAD`), `NEXA_DEPLOY_TOKEN`, `NEXA_ENVIRONMENT_URL`.
- **R2 · Probe gets heavier.** nx141/nx152 will now pull `postgres:16-alpine` (Docker disk is nearly full) and launch
  Chromium; estimate ~2–3 min total vs 52–72 s, well under the 15-min cap.
- **R3 · e2e has no `needs`** in the schema; services run for the whole session but the e2e step does not wait for them.
  Mitigation: the app retries the DB for 60 s on start (inside the probe's 60-s app-ready wait — tight; may need a
  longer `ready` budget in Nexa or a faster Postgres start).
- **R4 · Agent runs under egress allow-list** cannot `pnpm install` from the registry (`nx332-live.mjs:29`); more deps
  (pg, drizzle) only matter if NX-338's setup cache misses. Agents running `pnpm test` still need no DB (unit only).
- **R5 · Storage switch reaches the running test bed** on its next deploy (adds `db` service + `pulse-pg` volume).
  Notes are imported once from the JSON volume. The cutover on :5450 is the Conductor's call; I never deploy there.
- **R6 · Who posts `nexa/check`** on this PR (Nexa only posts it on its own onboarding commit).

## 5. How I'll verify (before asking to ship)

`scripts/check.sh` green; `scripts/check-full.sh` green with `pndev-*` containers then `down -v`; a deploy of two
different SHAs to `pndev-deploy` on **:5460** (second run of the same SHA = no rebuild), smoke green, rollback green;
the hook path from inside a `nexa-runner`-like container (if the image `nexa-runner:dev` may be used read-only — else a
plain `node:22` container); a JSON-import test with a copy of a `notes.json`. No Nexa probe run by me (needs the GitHub
token); I'd ask the Shipper/Conductor to run `nx141-live.mjs` against the branch (`NEXA_SPIKE_BRANCH`) to confirm L3.
All Docker work only while the Shipper is not `checking`, `--concurrency=2`.

## 6. Questions (my recommendation first)

1. **Deploy path for `command` mode (R1).** (a) **Host deploy hook** on 127.0.0.1:5451 with a bearer token, called by
   `nexa-deploy.sh` — *recommended*: keeps ADR-010's container rule, no Docker socket in a run. (b) NX-532 mounts the
   Docker socket into the deploy container — simplest, but a run with the socket owns the Mac. (c) NX-532 runs the
   command on the host for `command` mode — changes ADR-010.
2. **Storage.** (a) **Postgres + Drizzle, replace the JSON store** — *recommended*: real `services`, real migrations,
   one code path for agents. (b) Keep JSON and add Postgres behind a flag — two stores agents must keep in sync.
   (c) SQLite + Drizzle — no service, so `integration`/`services` are never exercised.
3. **Playwright version.** (a) **Pin to the runner's 1.65.0** and bump together from now on — *recommended*.
   (b) Keep 1.56.1 and install its Chromium in setup — needs registry access, fails under the egress policy.
4. **`docs.sync`.** (a) **`required`** — *recommended*: the test bed should exercise the docs gate. (b) `advisory`.
5. **Delivery.** (a) **One PR, 7 conventional commits (C1–C7)**, `nexa/check` posted by the Shipper after
   `scripts/check.sh` — *recommended*. (b) Split into 3 PRs (docs+unit / DB+integration+e2e / deploy).
6. **Test-bed cutover.** (a) **The Shipper redeploys :5450 from `nexa-testbed` after merge**, with a backup of
   `pulse-data` first — *recommended*. (b) Leave :5450 on the old build until NX-560 needs it.

## 7. Decisions (Conductor, 2026-11-30)

1. **Deploy path: host deploy hook (a), hardened.** Listens only on loopback / the Docker host gateway, never `0.0.0.0`.
   The bearer token is a Nexa deploy secret and never sits in the repo. It accepts only `deploy` / `rollback` of a SHA that
   exists in the local clone: no arbitrary commands, arguments or paths. One deploy at a time. Every call is logged.
   Egress allows only that host:port, and only for the deploy step. Written up as an ADR note for NX-532
   (`docs/adr-deploy-hook.md`). Option (b), the Docker socket, is refused because the socket is root on the host.
2. **Storage: Postgres + Drizzle (a).**
3. **Playwright pinned to 1.65.0 (a).**
4. **`docs.sync: advisory`** for now. `required` would block every review with `docs_impact_unknown` until NX-342 ships.
   Switch to `required` after NX-342.
5. **One PR, 7 commits (a).** The Conductor arranges how `nexa/check` is posted. The PR body carries the `check.sh` output.
6. **Cutover (a):** after the merge, the Shipper redeploys :5450, backing up `pulse-data` first.

The hook test may use `nexa-runner:dev` read-only, by image ID (no retag, no `rmi`). Docker only while the Shipper is not
`checking`, and only `pndev-*` projects on :5460.
