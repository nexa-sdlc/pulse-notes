# Pulse Notes

A tiny team notes/todo board. It exists as a **test bed for Nexa**,
a self-hosted AI SDLC platform: Nexa connects to this repo, has agents open PRs, reviews, merges and
deploys it locally. The repo is public and holds no secrets.

- `web/` React 19 + Vite + TypeScript (plain CSS, light/dark)
- `api/` Node 22 + Fastify + zod; notes in **Postgres 16** through Drizzle (migrations in `drizzle/`)
- `e2e/` Playwright Test suite; tests tagged `@smoke` are the post-deploy smoke
- `deploy/` Docker Compose project `pulse-testbed`, **host port 5450**, and the deploy hook Nexa uses
- `nexa.yaml` / `NEXA.md`: what Nexa runs and what agents read first

## Run

```sh
pnpm install
export DATABASE_URL=postgres://postgres:test@localhost:5432/pulse   # a local Postgres, see docs/README.md
pnpm dev          # api on :3000, web on :5173 (proxies /api)
pnpm check        # install, typecheck, lint, unit tests, build (the local gate, no Docker)
pnpm check:full   # + integration and e2e against throwaway Postgres containers
```

API: `GET/POST /api/notes`, `PATCH/DELETE /api/notes/:id`, `GET /health` -> `{status, version, commit}`
(`commit` comes from env `APP_COMMIT`). Details in [docs/api.md](docs/api.md).

## Deploy and smoke

```sh
./deploy/deploy.sh                 # builds pulse-notes:<short sha>, starts on http://localhost:5450, runs the smoke
./deploy/deploy.sh --sha <commit>  # deploy or roll back to any commit (rollback.sh <ref> does the same)
./deploy/smoke.sh [base-url]       # /health + the @smoke Playwright tests (default http://localhost:5450)
docker compose -p pulse-testbed -f deploy/docker-compose.yml down   # stop (add -v to remove the data)
```

The smoke needs a browser once: `pnpm exec playwright install chromium`.
The scripts never prune Docker. More in [docs/](docs/README.md).
