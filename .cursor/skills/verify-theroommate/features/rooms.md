# Rooms

Rooms lists the demo user's rooms, opens a room's detail page, and joins another room by code. With exactly one room, the list redirects into it unless the address includes `manage=true`.

## Sub-features

- `rooms-list` shows `My Rooms` with `Oak Street` (Owner) and `Cedar House` (Member).
- `rooms-open` opens Oak Street with members Maya Patel, Jordan Lee and Sam Kim, chores and utilities.
- `rooms-join` joins `Maple Loft` with code `MAP-4B71` (case-insensitive); an unknown code shows `Room code not found. Try demo code MAP-4B71.`
- `rooms-leave` leaves Cedar House (Maya is a roommate there); Oak Street has no Leave button because Maya is the owner.
- `rooms-redirect` opens the only room from `Rooms` once Maya is down to one room.

## How to get to it (user POV)

- Choose `Rooms` in the header.
- Open `http://localhost:3100/rooms` or `/rooms?manage=true`.

## Driving it with verify-theroommate

Preconditions:

- `doctor: ok`.
- Demo launched from `/login` with the seed (two rooms).

- **List entry.** Choose `Rooms`. The heading is `My Rooms`. Cards read `Oak Street` (`412 Oak St, Apt 3`, role tag `Owner`) and `Cedar House` (`88 Cedar Ave`). `Join with Code` and `+ New Room` are on the page.
- **Open a room.** Choose the `Oak Street` card. The URL is `/rooms/room-oak-street`, the heading is `Oak Street`, the code `OAK-3F19` and `3 of 6 members` are shown.
- **Join.** Back on the list, choose `Join with Code`. The hint mentions `MAP-4B71`. Submit `NOPE-1111`: the modal shows `Room code not found. Try demo code MAP-4B71.` Submit `map-4b71`: the modal closes and `Maple Loft` is on the list. Submitting `OAK-3F19` instead shows `You are already a member of this room.`
- **Leave.** Open `Cedar House` and choose `Leave`. The list no longer has it; it can be re-joined with `CED-8A22`.
- **Proof.** `artifacts/demo-workspace/rooms.aria.txt`, `rooms-joined.png` and `oak-street.png` from the banner recipe.

## Gotchas

- Maya may belong to at most 3 rooms. After joining Maple Loft, creating or joining another room fails with `You can belong to at most 3 rooms.`
- With one room left (for example after leaving Cedar House and deleting nothing else), `/rooms` redirects into it. Use `/rooms?manage=true` for the list.
- Changes persist in this browser's localStorage. Use `Reset Demo Data` before a recipe that assumes the seed.
