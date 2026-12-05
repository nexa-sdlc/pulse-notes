# ADR note: a host deploy hook for Nexa's `command` deploy (input for NX-532)

> Status: **accepted for the test bed** (Conductor, 2026-11-30). Proposed as the shape of NX-532's `command` mode.

## Context

Nexa's ADR-010 §3 runs a `command` deploy "in a run container from `nexa-runner` with only the deploy secret, the repo
at the merge SHA, the route timeout; exit 0 = success". That container runs `--read-only`, `--cap-drop ALL`, as uid 10001,
with **no Docker CLI and no Docker socket**, and behind NX-337's egress allow-list. So a deploy script in the repo cannot
run `docker compose` to deploy a local app such as this test bed (host port 5450).

Options considered:

| Option | Verdict |
|---|---|
| (a) A **host deploy hook**: a tiny service on the host that deploys a given SHA when asked with a token | **Chosen** |
| (b) Mount the Docker socket into the deploy container | **Refused**: the socket is root on the host; any repo code in the run would own the Mac |
| (c) Run `command` deploys on the host instead of in a container | Changes ADR-010; every repo's script would run unconfined on the host |

## Decision

1. **The hook** (`deploy/hook/server.mjs`, Node, no dependencies) runs on the host next to the deploy target.
   - Listens on **loopback or the Docker host gateway only**; it refuses `0.0.0.0` / `::`.
   - **Bearer token** read from a file (`HOOK_TOKEN_FILE`, at least 32 characters). Nexa holds the same value as the
     project's **deploy secret**. Never in the repo, argv, environment of child processes or logs. Compared in constant time.
   - **Fixed actions only:** `POST /deploy` and `POST /rollback` with exactly `{"sha":"<40 lowercase hex>"}`. The SHA must
     be **on `origin/main`** (`git merge-base --is-ancestor <sha> origin/main`, after a fetch of `main` only, never the
     agents' `nexa/*` branches): an unmerged commit gets 409 `not_on_main`, an unknown one 404. It then runs that clone's own
     `deploy/deploy.sh --sha <sha>`. No commands, arguments, refs or paths come from the caller.
   - **One deploy at a time** (409 while busy); a 20-minute timeout.
   - **Every call is logged** as one JSON line: time, peer address, action, SHA, HTTP status, result, duration.
     The token is never logged.
   - The response streams the deploy log; the last line is `NEXA-DEPLOY-RESULT ok` or `NEXA-DEPLOY-RESULT failed exit=<n>`.
2. **The repo's command** (`deploy/nexa-deploy.sh [deploy|rollback]`) is what the project route points at
   (`deploy: { mode: command, command: { run: ./deploy/nexa-deploy.sh, ... } }`). It reads the SHA from
   `NEXA_DEPLOY_SHA` (default `git rev-parse HEAD`, which is the merge SHA in the deploy container) and the token from
   `NEXA_DEPLOY_TOKEN_FILE` or `NEXA_DEPLOY_TOKEN`. It passes the token to curl on stdin, so it is never in a command line.
   It exits 0 only on `NEXA-DEPLOY-RESULT ok`.
3. **Egress:** the deploy step's allow-list holds exactly the hook's `host:port` (`host.docker.internal:5451` on Docker
   Desktop), and only the deploy step gets it.
4. **`deploy.sh` is idempotent.** The image is tagged `pulse-notes:<short sha>` and built only when missing. Deploying the
   same SHA again changes nothing. A lock directory allows one deploy per Compose project. The post-deploy smoke checks
   `/health` reports that SHA, then runs the `@smoke` tests.

## What NX-532 should take from this

- The env contract: `NEXA_DEPLOY_SHA` (full SHA), the deploy secret as a **file** (`NEXA_DEPLOY_TOKEN_FILE`, 0400,
  like the Claude credential) rather than an env var, and `NEXA_ENVIRONMENT_URL` for scripts that want it.
- A per-step egress entry for the deploy target, nothing wider.
- Stream the command's output into `evidence/<sha>/deploy.log` (ADR-010 §5); the result line makes failures readable.
- Rollback (`revert_and_reopen`) can call the same command with `rollback` after Nexa's own `git revert`.

## Running the hook on the test-bed host

```sh
# once: a token only the owner can read; give the same value to Nexa as the project's deploy secret
umask 077; openssl rand -hex 32 > ~/.pulse-deploy-hook.token
# start (from the test-bed clone that deploys to :5450)
HOOK_TOKEN_FILE=~/.pulse-deploy-hook.token HOOK_REPO=/path/to/test-bed-clone \
  HOOK_LOG=~/pulse-deploy-hook.log node deploy/hook/server.mjs
```

## Consequences

- One more host process to keep running for the test bed (a launchd job later if needed).
- The hook runs its clone's checked-out `deploy/deploy.sh` and `deploy/docker-compose.yml`, never the deployed commit's
  copies. Only the image is built from the commit (`PULSE_BUILD_CONTEXT` = a worktree of the SHA). A merged PR therefore
  cannot change what Docker runs on the host (mounts, privileges, extra services) until a person updates the clone.
- Rolling back to a commit from before Postgres still uses the current Compose file. That old app ignores
  `DATABASE_URL` and reads the `pulse-data` volume, which is kept (renamed `notes.json.imported` after the first import,
  so a rollback that far shows an empty list; the notes stay in Postgres).
