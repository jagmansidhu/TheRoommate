# Demo Mode gate

`/login`, `/register` and `/verify` all show the Demo Mode gate instead of an account form. One button starts a browser-only demo session as Maya Patel and opens the dashboard. No request leaves the browser.

## Sub-features

- `gate-open` shows the gate (badge `Demo Mode · Backend offline`, heading `Explore TheRoommate`, button `Launch Interactive Demo`) with no email or password field.
- `gate-aliases` shows the same gate on `/register` and `/verify?token=anything`, without changing the URL.
- `gate-launch` starts the demo session and lands on `/dashboard` greeting `Welcome back, Maya`.
- `gate-guard` shows the gate for any signed-in route (for example `/dashboard`) while no demo session exists.

## How to get to it (user POV)

- Open `http://localhost:3100/login`.
- On the logged-out header, choose `Try Demo`.
- On the landing page, choose `Try Interactive Demo` (hero), `Try Demo` (bottom band) or `Try Demo` (footer).
- Open `/register` or `/verify` directly (old email links).
- Open `/dashboard` with no demo session.

## Driving it with verify-theroommate

Preconditions:

- `doctor: ok`.
- Browser origin `http://localhost:3100` with empty site data (a fresh `drive.mjs` run always starts empty).

- **Open the gate.** Go to `/login`. The heading is `Explore TheRoommate`. There is no textbox `Email address` or `Password`. The button `Launch Interactive Demo` and the link `Back to overview` are on the page.
- **Aliases.** Go to `/register`. The same heading and button appear, and the URL stays `/register`. Repeat for `/verify?token=abc`.
- **Launch.** Choose `Launch Interactive Demo`. The URL becomes `/dashboard`, the heading is `Dashboard`, and the line under it is `Welcome back, Maya`. `Active Rooms` is `2` and `Vacuum living room` is under `Chores Due Today`. The Demo Mode banner is visible.
- **Stored state.** The session survives a reload: reopen `/dashboard` in the same browser and it is still the dashboard, not the gate. In DevTools, `localStorage.theroommate_demo_session` is `"true"` and `theroommate_demo_state_v1` holds the seeded JSON.
- **Proof.** Headless:

  ```bash
  node .cursor/skills/verify-theroommate/scripts/drive.mjs --out .cursor/skills/verify-theroommate/artifacts/demo-gate \
    goto:/login wait:"Explore TheRoommate" absent:"Email address" snap:gate \
    goto:/register wait:"Launch Interactive Demo" url:/register \
    click:"Launch Interactive Demo" wait:"Welcome back, Maya" url:/dashboard wait:"Vacuum living room" snap:dashboard
  ```

  `notes.txt` records `gate-launch` and the entry `/login`.

## Gotchas

- `drive.mjs` waits on `textContent`. Buttons are uppercased by CSS, so `innerText` reads `LAUNCH INTERACTIVE DEMO`; do not match on rendered case.
- Each `drive.mjs` run uses a fresh browser profile, so localStorage does not carry between runs. Start every run at `/login` and launch.
- Setting `localStorage.appAuth = "true"` by hand also counts as a demo session. That is not proof of the gate; click the button.
- The dashboard counts come from fixtures dated relative to today. `Chores Due Today` is `1` unless the seed was mutated.
