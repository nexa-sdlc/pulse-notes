#!/usr/bin/env bash
# Redeploy an earlier commit: deploy/rollback.sh <commit|tag|branch>. Same as deploy.sh --sha (same env).
set -euo pipefail
exec bash "$(dirname "$0")/deploy.sh" --sha "${1:?usage: rollback.sh <git-ref>}"
