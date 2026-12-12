#!/usr/bin/env bash
# Smoke-test a running instance: /health must say ok (and report EXPECT_COMMIT when set), then the @smoke Playwright tests.
#   deploy/smoke.sh [base-url]     # default $BASE_URL or http://localhost:5450
# Needs `pnpm install` once in this clone, and Chromium for @playwright/test: `pnpm exec playwright install chromium`.
set -euo pipefail
cd "$(dirname "$0")/.."

export BASE_URL="${1:-${BASE_URL:-http://localhost:5450}}"

health="$(curl -fsS --retry 15 --retry-connrefused --retry-delay 1 "$BASE_URL/health")"
echo "health: $health"
grep -q '"status":"ok"' <<<"$health" || { echo "unhealthy" >&2; exit 1; }
if [[ -n "${EXPECT_COMMIT:-}" ]]; then
  grep -q "\"commit\":\"${EXPECT_COMMIT}\"" <<<"$health" || { echo "expected commit $EXPECT_COMMIT" >&2; exit 1; }
fi

pnpm exec playwright test --grep @smoke
