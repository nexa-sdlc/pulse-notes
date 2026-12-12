#!/usr/bin/env bash
# The full local gate: scripts/check.sh, then integration and e2e against throwaway Postgres containers (Docker).
# Everything it starts is removed at the end. Use this before a pull request that touches the API, the DB or the UI.
set -euo pipefail
cd "$(dirname "$0")/.."

bash scripts/check.sh
bash scripts/integration.sh
bash scripts/e2e.sh
echo "check-full: all green"
