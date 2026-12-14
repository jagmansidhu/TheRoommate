---
name: verify-theroommate
description: Drive the TheRoommate web app in Demo Mode (React on port 3100, no backend) through the Demo Mode gate, the dashboard, rooms, room creation and the demo banner, and capture proof. Use when a change touches the frontend, the demo store, login, rooms, or the user path has to be shown working.
---

# Verify TheRoommate

TheRoommate's primary surface is the React app in `frontend/`. It currently runs in **Demo Mode**: `frontend/src/apiClient.js` answers every call from the in-browser store in `frontend/src/demo/`, seeded with Maya Patel's Oak Street and Cedar House workspace and saved to `localStorage`. The Spring Boot API in `backend/` is offline in production and is not started by this skill. Chat is a placeholder and is not a verification target.

| Piece | Where |
|---|---|
| Web | `http://localhost:3100` |
| Demo user | Maya Patel, `maya@oakstreet.demo` (no password; `Launch Interactive Demo` on `/login`) |
| Demo state | `localStorage.theroommate_demo_state_v1`, session flag `theroommate_demo_session` |
| Join code for a third room | `MAP-4B71` (Maple Loft) |

The port is fixed. If it is taken, stop. Do not point this skill at a dev server you did not start.

## Launch

From the repo root:

```bash
.cursor/skills/verify-theroommate/scripts/launch.sh
```

The script installs `frontend/node_modules` if missing, starts `npm start` in `frontend/` with `PORT=3100`, and double-forks it into a new session so it survives the script. Ready means the dev-server log contains `Compiled successfully` and `http://localhost:3100/login` returns `index.html` with `<title>TheRoommate</title>`. The heading `Explore TheRoommate` is client-rendered. Curl cannot see it. The browser drive is what proves that heading.

Teardown is `scripts/cleanup.sh`. Run it after a failed launch too, so a half-started dev server does not keep the port.

## Doctor

```bash
.cursor/skills/verify-theroommate/scripts/doctor.sh
```

Run this first whenever something looks off. It is read-only. It checks that the recorded frontend pid is alive and is `npm` or `react-scripts`, and that `/login` returns the HTML shell titled `TheRoommate`. `doctor: ok` is the only passing line that matters.

## Drive

Use the Cursor IDE browser tools against `http://localhost:3100`, or the headless driver below. Prefer the accessible name (`Launch Interactive Demo`, `Dashboard`, `My Rooms`, `Oak Street`) over coordinates. The feature files in `features/` are the recipes. Read `features/README.md` before driving, then follow one feature file completely.

Headless driver (Chromium over the DevTools protocol, Node 22+, no npm packages):

```bash
node .cursor/skills/verify-theroommate/scripts/drive.mjs --out .cursor/skills/verify-theroommate/artifacts/<feature-id> \
  goto:/login click:"Launch Interactive Demo" wait:"Welcome back, Maya" snap:dashboard
```

Steps are `goto:`, `click:`, `fill:Label=value`, `upload:Label=path`, `check:`, `checked:`, `wait:`, `absent:`, `url:` and `snap:` (see the header of `drive.mjs`). Each run starts with an empty browser profile, so each run starts at `/login`. On failure it writes `failure.png` to the output directory. Set `CHROME_BIN` if `chromium-browser` is not on `PATH`.

## Evidence

Write proof under `.cursor/skills/verify-theroommate/artifacts/<feature-id>/`. Capture the action and the state after it: an accessibility snapshot and a screenshot of the page that shows the app name `TheRoommate` and the result you claim. For a mutation, also keep a second view (reload the page or navigate away and back in the same browser). Name the feature id and the entry point in a `notes.txt` next to those files.

Exercise the real UI. Do not call `handleDemoRequest`, write `localStorage` by hand, or flip `appAuth` and call that the proof. Onboarding (`Welcome to DaRoommate`) means the client believes Maya has no rooms; with the seed that is a failure.

## Cleanup

```bash
.cursor/skills/verify-theroommate/scripts/cleanup.sh
```

This kills the frontend pid recorded in `run/frontend.pid` (and its children) only when that process is `npm` or `react-scripts`, then deletes `run/`. It does not delete `artifacts/`.

## Helpers

- `.cursor/skills/verify-theroommate/scripts/launch.sh`
- `.cursor/skills/verify-theroommate/scripts/doctor.sh`
- `.cursor/skills/verify-theroommate/scripts/cleanup.sh`
- `.cursor/skills/verify-theroommate/scripts/drive.mjs`

All four are executable.
