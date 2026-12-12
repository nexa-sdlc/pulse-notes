#!/usr/bin/env bash
# Entry for Nexa's `command` deploy (NX-532). Runs inside a nexa-runner container, which has no Docker, so it asks the
# host's deploy hook (deploy/hook/server.mjs) to deploy one commit and streams the hook's log. See docs/adr-deploy-hook.md.
#
#   deploy/nexa-deploy.sh [deploy|rollback]
#
# Env (from Nexa): NEXA_DEPLOY_SHA (default: HEAD of this checkout = the merge SHA), the hook token in
# NEXA_DEPLOY_TOKEN_FILE or NEXA_DEPLOY_TOKEN, the hook address in NEXA_DEPLOY_REACH (Nexa closes the step's egress and
# opens only that origin, through its proxy NEXA_DEPLOY_PROXY), else PULSE_DEPLOY_HOOK (default http://host.docker.internal:5451).
# Exit 0 only when the hook reports `NEXA-DEPLOY-RESULT ok` (deploy + smoke passed).
# The token goes to curl on stdin (-H @-), so it is never in argv, the environment of curl's command line, or the log.
set -euo pipefail
cd "$(dirname "$0")/.."

action="${1:-deploy}"
[[ "$action" == deploy || "$action" == rollback ]] || { echo "usage: nexa-deploy.sh [deploy|rollback]" >&2; exit 2; }

sha="${NEXA_DEPLOY_SHA:-$(git rev-parse HEAD)}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "NEXA_DEPLOY_SHA must be a full 40-character commit sha" >&2; exit 2; }

if [[ -n "${NEXA_DEPLOY_TOKEN_FILE:-}" ]]; then
  token="$(tr -d '[:space:]' < "$NEXA_DEPLOY_TOKEN_FILE")"
else
  token="${NEXA_DEPLOY_TOKEN:-}"
fi
[[ -n "$token" ]] || { echo "no deploy token: set NEXA_DEPLOY_TOKEN_FILE or NEXA_DEPLOY_TOKEN" >&2; exit 2; }

hook="${NEXA_DEPLOY_REACH:-${PULSE_DEPLOY_HOOK:-http://host.docker.internal:5451}}"
hook="${hook%/}"
proxy=()
[[ -n "${NEXA_DEPLOY_PROXY:-}" ]] && proxy=(--proxy "$NEXA_DEPLOY_PROXY")
out="$(mktemp)"
trap 'rm -f "$out"' EXIT

echo "asking $hook to $action $sha"
set +e
printf 'Authorization: Bearer %s\n' "$token" |
  curl -sS -N --max-time 1500 ${proxy[@]+"${proxy[@]}"} -H @- -H 'content-type: application/json' \
    --data "{\"sha\":\"$sha\"}" -w '\nhttp %{http_code}\n' "$hook/$action" | tee "$out"
curl_exit=${PIPESTATUS[1]}
set -e
unset token

if [[ $curl_exit -ne 0 ]]; then echo "the deploy hook did not answer (curl exit $curl_exit)" >&2; exit 1; fi
if grep -qx 'NEXA-DEPLOY-RESULT ok' "$out"; then echo "deploy $sha: ok"; exit 0; fi
echo "deploy $sha: failed" >&2
exit 1
