# Dashboard

The dashboard greets the signed-in demo user by first name and shows how many chores are due today, upcoming bills, active rooms and chores completed this week. Chore and bill checkboxes save to the demo store.

## Sub-features

- `dashboard-open` shows the dashboard for Maya after launching the demo.
- `dashboard-counts` shows `Chores Due Today` `1`, `Upcoming Bills` `3`, `Active Rooms` `2`, `Completed This Week` `3` on the seed.
- `dashboard-toggle` marks `Vacuum living room` complete; the room page for Oak Street shows it checked too.
- `dashboard-nav` returns to the dashboard from the header.

## How to get to it (user POV)

- Launch the demo from `/login`. The app opens `/dashboard`.
- Choose `Dashboard` in the header.
- Choose the `TheRoommate` logo in the header while in the demo.

## Driving it with verify-theroommate

Preconditions:

- `doctor: ok`.
- Demo launched from `/login` with the seed untouched (or `Reset Demo Data` chosen first).

- **Read the header.** The heading is `Dashboard`. The line under it is `Welcome back, Maya`. The header contains `Dashboard`, `Calendar`, `Profile`, `Rooms`, `Personal` and `Exit Demo`. The Demo Mode banner sits under it.
- **Read the counts.** `Active Rooms` is `2`. `Chores Due Today` lists `Vacuum living room`. `Upcoming Bills` lists `Internet` ($28.00), `Electric` ($41.50) and `Water` ($18.00, checked).
- **Toggle.** Check `Vacuum living room`. Open `/rooms/room-oak-street`; under `Upcoming Chores` the same chore is checked.
- **Header entry.** Choose `Rooms`, then `Dashboard`. The heading is `Dashboard` again.
- **Proof.** `artifacts/demo-gate/dashboard.png` and `.aria.txt` from the gate recipe show `TheRoommate`, `Dashboard`, `Welcome back, Maya` and `Active Rooms`. `notes.txt` records `dashboard-counts`.

## Gotchas

- Seed dates are relative to the moment the demo state was first created, not to now. A state created yesterday shows yesterday's chore as overdue and `Chores Due Today` as `0`. Choose `Reset Demo Data` to re-seed for today.
- Onboarding (`Welcome to DaRoommate`) appears only if Maya leaves or deletes every room and has not dismissed it. It is not a failed dashboard after that, but it is with the seed.
- The welcome line uses `firstName`. If the profile recipe changed the first name, the greeting follows it.
