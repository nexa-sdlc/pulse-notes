#!/usr/bin/env bash
# Deploy one commit of this repo to the local test bed, then smoke-test it.
#
#   deploy/deploy.sh                 # deploy HEAD
#   deploy/deploy.sh --sha <commit>  # deploy (or roll back to) any commit in this clone
#
# Env: PULSE_PROJECT (Compose project, default pulse-testbed), PULSE_PORT (host port, default 5450),
#      SKIP_SMOKE=1 (deploy only). Never prunes Docker; volumes are kept.
# Idempotent: the image is tagged pulse-notes:<short sha> and built only when that tag is missing; deploying the same
# commit again leaves the running containers as they are. One deploy per project at a time (a lock directory).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"

rev="HEAD"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --sha) rev="${2:?--sha needs a commit}"; shift 2 ;;
    *) echo "usage: deploy.sh [--sha <commit>]" >&2; exit 2 ;;
  esac
done

project="${PULSE_PROJECT:-pulse-testbed}"
port="${PULSE_PORT:-5450}"
[[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { echo "bad PULSE_PROJECT: $project" >&2; exit 2; }
[[ "$port" =~ ^[0-9]+$ ]] || { echo "bad PULSE_PORT: $port" >&2; exit 2; }

sha="$(git -C "$root" rev-parse --verify --quiet "${rev}^{commit}")" || { echo "unknown commit: $rev" >&2; exit 3; }
short="$(git -C "$root" rev-parse --short "$sha")"

lock="${TMPDIR:-/tmp}/pulse-deploy-${project}.lock"
mkdir "$lock" 2>/dev/null || { echo "another deploy of $project is running ($lock)" >&2; exit 4; }
work="$(mktemp -d)"
cleanup() {
  git -C "$root" worktree remove --force "$work" >/dev/null 2>&1 || rm -rf "$work"
  rmdir "$lock" 2>/dev/null || true
}
trap cleanup EXIT

echo "deploying $short ($sha) as $project on :$port"
git -C "$root" worktree add --detach --quiet "$work" "$sha"

# The Compose file is always this clone's (trusted), never the deployed commit's: a merged change cannot alter what
# Docker runs on the host (mounts, privileges). Only the image is built from the commit (PULSE_BUILD_CONTEXT).
export APP_COMMIT="$short" PULSE_PORT="$port" PULSE_BUILD_CONTEXT="$work"
compose=(docker compose -p "$project" -f "$root/deploy/docker-compose.yml")
image="$("${compose[@]}" config --images | grep -v '^postgres' | head -1)"
if docker image inspect "$image" >/dev/null 2>&1; then
  echo "image $image exists: no build"
else
  "${compose[@]}" build app
fi
"${compose[@]}" up -d --wait --no-build

if [[ "${SKIP_SMOKE:-}" != "1" ]]; then
  EXPECT_COMMIT="$short" bash "$root/deploy/smoke.sh" "http://localhost:$port"
fi
echo "deployed $short OK"
