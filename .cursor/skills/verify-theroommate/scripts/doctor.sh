#!/usr/bin/env bash
# Read-only: is the verification frontend worth driving?
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
STATE="$SKILL_DIR/run/state.env"

if [[ ! -f "$STATE" ]]; then
  echo "No verification state file. Launch first." >&2
  exit 1
fi
# shellcheck disable=SC1090
source "$STATE"

fail() {
  echo "doctor: $1" >&2
  exit 1
}

pid="${FRONTEND_PID:-}"
[[ -n "$pid" ]] || fail "frontend pid missing"
kill -0 "$pid" 2>/dev/null || fail "frontend pid $pid is not running"
cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
grep -q -e "react-scripts" -e "npm" <<<"$cmd" || fail "pid $pid is not the verification frontend ($cmd)"

curl -sf "$WEB_URL/login" | grep -q "<title>TheRoommate</title>" \
  || fail "app shell is not at $WEB_URL/login (curl sees index.html, not the React heading)"

echo "doctor: ok"
echo "web $WEB_URL"
echo "frontend pid $pid"
