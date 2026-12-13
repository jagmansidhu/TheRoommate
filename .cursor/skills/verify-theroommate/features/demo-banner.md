# Demo Mode banner

A yellow bar under the signed-in navbar on every in-app page says the app is in Demo Mode and offers `Reset Demo Data` and `Exit Demo`.

## Sub-features

- `banner-visible` shows the banner (`Demo Mode`, `Exploring Maya's Oak Street demo`) on `/dashboard`, `/rooms`, `/rooms/:id`, `/calendar`, `/personal` and `/profile`.
- `banner-reset` restores the seeded fixtures and remounts the current page; the button reads `Reset!` for about two seconds.
- `banner-exit` ends the session, returns to `/`, and hides the banner. The navbar `Exit Demo` button does the same.

## How to get to it (user POV)

- Launch the demo from `/login`. The banner is on every signed-in page.

## Driving it with verify-theroommate

Preconditions:

- `doctor: ok`.
- Demo launched from `/login` in this browser.

- **Mutate.** Choose `Rooms`, then `Join with Code`. Fill `Room Code` with `MAP-4B71` and choose `Join Room`. `Maple Loft` appears on `My Rooms`.
- **Reset.** Choose `Reset Demo Data`. The button reads `Reset!`. Choose `Rooms`: `Oak Street` and `Cedar House` are listed and `Maple Loft` is gone.
- **Exit.** Choose `Exit Demo`. The URL is `/`, the landing hero shows `Try Interactive Demo`, and the banner is gone. Opening `/dashboard` shows the gate.
- **Proof.** Headless:

  ```bash
  node .cursor/skills/verify-theroommate/scripts/drive.mjs --out .cursor/skills/verify-theroommate/artifacts/demo-workspace \
    goto:/login click:"Launch Interactive Demo" wait:"Welcome back, Maya" \
    click:"Rooms" wait:"My Rooms" wait:"Cedar House" snap:rooms \
    click:"Join with Code" fill:"Room Code=NOPE-1111" click:"Join Room" wait:"Room code not found" \
    fill:"Room Code=map-4b71" click:"Join Room" wait:"Maple Loft" snap:rooms-joined \
    goto:/rooms/room-oak-street wait:"Jordan Lee" snap:oak-street \
    click:"Calendar" wait:"House meeting" snap:calendar \
    click:"Personal" wait:"Trader Joe" snap:budget \
    click:"Reset Demo Data" wait:"Reset!" click:"Rooms" wait:"Cedar House" absent:"Maple Loft" snap:after-reset \
    click:"Exit Demo" url:/ wait:"Try Interactive Demo" absent:"Reset Demo Data" snap:after-exit \
    goto:/dashboard wait:"Launch Interactive Demo"
  ```

  `notes.txt` records `banner-reset`, `banner-exit` and the entry `/login`.

## Gotchas

- There are two `Exit Demo` buttons (navbar and banner). `click:"Exit Demo"` picks the navbar one; both call the same logout.
- Reset keeps the session. Exit keeps the stored demo state, so launching again shows earlier changes until `Reset Demo Data` is used.
- The banner is hidden while onboarding (`Welcome to DaRoommate`) is shown. With the seed, onboarding never shows.
