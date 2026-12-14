# TheRoommate verification map

This directory is the maintained source for verifying the user-facing behavior of TheRoommate. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- The app runs in Demo Mode: the frontend answers every API call from `frontend/src/demo/demoStore.js`. No backend, database or seeded account is involved.
- Launch with `.cursor/skills/verify-theroommate/scripts/launch.sh` (frontend only, `http://localhost:3100`).
- Run `.cursor/skills/verify-theroommate/scripts/doctor.sh` and require `doctor: ok`.
- Every recipe starts from `/login` → `Launch Interactive Demo`, which signs in as Maya Patel with Oak Street and Cedar House. Use `Reset Demo Data` when a recipe needs the untouched seed.
- Never drive an instance that was not started by this verification run.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer ARIA roles and accessible names over CSS selectors or screen coordinates.
- Treat every command as literal. Keep quoted names unchanged.
- Drive the browser with the Cursor IDE browser tools, or headless with `scripts/drive.mjs` (see `SKILL.md`).
- Confirm stored state by reloading the page in the same browser, or by reading `localStorage.theroommate_demo_state_v1`. There is no API to curl.
- Cleanup stops the frontend only. Do not remove proof artifacts.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes an accessibility snapshot and a screenshot with `TheRoommate` visible.
- Mutation proof includes a second view after a reload or a navigation away and back.
- Record the feature id and entry point in `artifacts/<feature-id>/notes.txt`.
- Report an unreachable path with the attempted step and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-theroommate` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact step and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Demo Mode gate](./demo-gate.md) covers `/login`, `/register` and `/verify` showing the gate, and launching into the dashboard.
- [Demo Mode banner](./demo-banner.md) covers the in-app banner, `Reset Demo Data` and `Exit Demo`.
- [Dashboard](./dashboard.md) covers Maya's greeting, home counts and completion toggles.
- [Rooms](./rooms.md) covers the room list, room detail, joining by code and leaving.
- [Create a room](./create-room.md) covers the create-room modal, a saved room and the 3-room cap.
- [Groceries](./groceries.md) covers the room grocery list, adding items with prices, marking bought, receipts and role limits.
