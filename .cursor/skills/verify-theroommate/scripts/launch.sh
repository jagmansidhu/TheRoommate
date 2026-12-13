#!/usr/bin/env bash
# Start the TheRoommate frontend for verification. The app runs in Demo Mode:
# every API call is answered in the browser, so no backend or database is started.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT="$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel)"
RUN_DIR="$SKILL_DIR/run"
STATE="$RUN_DIR/state.env"
WEB_URL="http://localhost:3100"

port_busy() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

web_html_ok() {
  curl -sf "$WEB_URL/login" | grep -q "<title>TheRoommate</title>"
}

if [[ -f "$STATE" ]] && web_html_ok; then
  echo "Verification frontend already usable at $WEB_URL."
  exit 0
fi

if port_busy 3100; then
  echo "Port 3100 is already in use. Refusing to start a second frontend." >&2
  exit 1
fi

if [[ ! -d "$ROOT/frontend/node_modules" ]]; then
  echo "Installing frontend dependencies."
  npm --prefix "$ROOT/frontend" ci --legacy-peer-deps
fi

mkdir -p "$RUN_DIR"
echo "Starting frontend on $WEB_URL."
: >"$RUN_DIR/frontend.log"
# Double-fork into a new session so the dev server survives this script exiting.
# A background job of this shell is killed with the shell.
FRONTEND_DIR="$ROOT/frontend" python3 - "$RUN_DIR/frontend.pid" "$RUN_DIR/frontend.log" <<'PY'
import os, sys
pidfile, logfile = sys.argv[1:]
if os.fork() > 0:
    os.wait()
    raise SystemExit(0)
os.setsid()
log = open(logfile, "ab", buffering=0)
os.dup2(log.fileno(), 1)
os.dup2(log.fileno(), 2)
child = os.fork()
if child > 0:
    with open(pidfile, "w") as fh:
        fh.write(str(child))
    os._exit(0)
os.environ["PORT"] = "3100"
os.environ["BROWSER"] = "none"
os.chdir(os.environ["FRONTEND_DIR"])
os.execvp("npm", ["npm", "start"])
PY

web_ready=0
for _ in $(seq 1 90); do
  # The Demo Mode gate is rendered by React. Curl only sees index.html.
  if web_html_ok && grep -q -e "Compiled successfully" -e "webpack compiled successfully" "$RUN_DIR/frontend.log"; then
    web_ready=1
    break
  fi
  sleep 2
done
if [[ "$web_ready" -ne 1 ]]; then
  echo "Frontend did not serve index.html. See $RUN_DIR/frontend.log" >&2
  exit 1
fi

cat >"$STATE" <<STATE_EOF
WEB_URL=$WEB_URL
FRONTEND_PID=$(cat "$RUN_DIR/frontend.pid")
STATE_EOF

echo "Ready. Web $WEB_URL (Demo Mode, no backend)"
