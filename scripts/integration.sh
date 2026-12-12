#!/usr/bin/env bash
# Runs the integration suite against a throwaway Postgres (Docker), then removes it.
# Set DATABASE_URL to use an existing database instead (that is what Nexa does: service `postgres` in nexa.yaml).
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -z "${DATABASE_URL:-}" ]]; then
  name="pndev-int-$$"
  trap 'docker rm -f -v "$name" >/dev/null 2>&1 || true' EXIT
  docker run -d --name "$name" --label pulse.throwaway=1 \
    -e POSTGRES_PASSWORD=test -e POSTGRES_DB=pulse -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
  port="$(docker port "$name" 5432/tcp | head -1 | sed 's/.*://')"
  export DATABASE_URL="postgres://postgres:test@127.0.0.1:${port}/pulse"
  echo "throwaway postgres $name on 127.0.0.1:${port}"
fi

pnpm test:integration
