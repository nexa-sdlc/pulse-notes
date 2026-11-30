#!/usr/bin/env bash
# Runs the full Playwright suite locally: a throwaway Postgres (Docker), the built app on a free port, then cleans up.
# With BASE_URL set it only runs the tests against that URL (nothing is started).
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -n "${BASE_URL:-}" ]]; then exec pnpm e2e "$@"; fi

name="pndev-e2e-$$"
app_pid=""
cleanup() {
  [[ -n "$app_pid" ]] && kill "$app_pid" 2>/dev/null || true
  docker rm -f -v "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --name "$name" --label pulse.throwaway=1 \
  -e POSTGRES_PASSWORD=test -e POSTGRES_DB=pulse -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
db_port="$(docker port "$name" 5432/tcp | head -1 | sed 's/.*://')"
app_port="$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")"

pnpm build >/dev/null
DATABASE_URL="postgres://postgres:test@127.0.0.1:${db_port}/pulse" PORT="$app_port" DATA_DIR="$(mktemp -d)" \
  node api/dist/server.js > "${TMPDIR:-/tmp}/pulse-e2e-app.log" 2>&1 &
app_pid=$!
export BASE_URL="http://127.0.0.1:${app_port}"
for _ in $(seq 1 60); do curl -fs -o /dev/null "$BASE_URL/health" && break; sleep 1; done
curl -fsS -o /dev/null "$BASE_URL/health" || { echo "app did not start"; tail -n 30 "${TMPDIR:-/tmp}/pulse-e2e-app.log"; exit 1; }

pnpm e2e "$@"
