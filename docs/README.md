# Pulse Notes docs

Pulse Notes is a small team notes / todo board. It exists as the **test bed for Nexa**: Nexa connects to this repo,
agents open pull requests on it, Nexa reviews, tests, merges and deploys it to a local test bed, then smoke-tests it.

| Page | What is in it |
|---|---|
| [architecture.md](./architecture.md) | The parts (web, API, Postgres), the data model, how tests and deploys run, how Nexa uses each `nexa.yaml` capability |
| [api.md](./api.md) | HTTP endpoints, payloads, status codes and errors |
| [adr-deploy-hook.md](./adr-deploy-hook.md) | Why deploys go through a host deploy hook, and how to run it |
| [plan-hardening.md](./plan-hardening.md) | The plan that took the repo from readiness L1 to L3 (history) |

## Quick start

Requirements: Node 22, pnpm 11 (`corepack enable`), Docker (for Postgres, the integration and e2e suites and deploys).

```sh
pnpm install
docker run -d --name pulse-dev-db -e POSTGRES_PASSWORD=test -e POSTGRES_DB=pulse -p 5432:5432 postgres:16-alpine
export DATABASE_URL=postgres://postgres:test@localhost:5432/pulse
pnpm dev            # API on :3000 (applies migrations on start), web on :5173 (proxies /api and /health)
```

## Checks

| Command | What it runs | Needs |
|---|---|---|
| `pnpm check` | install, typecheck, lint, unit tests (`reports/unit.xml`), build. The local gate behind `nexa/check` | nothing |
| `pnpm test` | unit tests: api (in-memory store), web (jsdom), deploy hook | nothing |
| `bash scripts/integration.sh` | the API against a throwaway Postgres (`reports/integration.xml`) | Docker |
| `bash scripts/e2e.sh` | Playwright against the built app + a throwaway Postgres (`reports/e2e.xml`) | Docker, Chromium (`pnpm exec playwright install chromium`) |
| `pnpm check:full` | all of the above | Docker |

## Database changes

1. Edit `api/src/db/schema.ts`.
2. `pnpm db:generate` writes the next SQL migration to `drizzle/` (commit it, with `drizzle/meta/`).
3. The API applies pending migrations on start. Migrations are additive: never edit or delete an applied one.

## Deploy

```sh
deploy/deploy.sh                    # deploy HEAD to the test bed (http://localhost:5450), then the smoke
deploy/deploy.sh --sha <commit>     # deploy or roll back to a commit; same commit twice = no rebuild
deploy/smoke.sh [url]               # /health + the @smoke Playwright tests
PULSE_PROJECT=pulse-try PULSE_PORT=5460 deploy/deploy.sh   # a second, separate instance
```

Nexa deploys through `deploy/nexa-deploy.sh` and the host deploy hook ([adr-deploy-hook.md](./adr-deploy-hook.md)).
The scripts never prune Docker and keep volumes.
