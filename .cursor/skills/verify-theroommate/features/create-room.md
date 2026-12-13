# Create a room

Create a room lets the demo user save a name, address and description, then see that room on the list with themselves as owner.

## Sub-features

- `create-open` opens the modal from the list.
- `create-save` stores the room and shows it on `My Rooms`.
- `create-cancel` closes the modal and does not add the draft.
- `create-cap` refuses a fourth room with `You can belong to at most 3 rooms.`

## How to get to it (user POV)

- On `My Rooms`, choose `+ New Room`.
- On the empty list, choose `Create Room`.

## Driving it with verify-theroommate

Preconditions:

- `doctor: ok`.
- Demo launched from `/login` with the seed (Oak Street and Cedar House).
- The browser is on `http://localhost:3100/rooms?manage=true` and the heading is `My Rooms`.

- **Open the modal.** Choose `+ New Room`. The heading `Create New Room` appears, with textboxes `Room Name`, `Address` and `Description`, and buttons `Cancel` and `Create Room`.
- **Cancel a draft.** Fill `Room Name` with `Discard Cottage`, then choose `Cancel`. The list has no `Discard Cottage`.
- **Save a room.** Choose `+ New Room` again. Fill `Room Name` with `Verify Cottage`, `Address` with `1 Verify Lane`. Choose `Create Room`. The list shows `Verify Cottage` (Owner), `Oak Street` and `Cedar House`.
- **Cap.** Choose `+ New Room`, fill `Room Name` with `Fourth` and `Address` with `4 Cap Road`, choose `Create Room`. The modal shows `You can belong to at most 3 rooms.`
- **Confirm stored state.** Reload `/rooms?manage=true`; `Verify Cottage` is still listed (it lives in `localStorage.theroommate_demo_state_v1`).
- **Proof.** Save the list after reload to `artifacts/create-room/list.aria.txt` and `list.png`. `notes.txt` records `create-save` and the entry `/rooms?manage=true`.

## Gotchas

- The seed already uses two of the three room slots, so only one create succeeds. Choose `Reset Demo Data` to start over.
- `Cancel` must be chosen before `Create Room` on the discard draft. Submitting `Discard Cottage` stores it and uses the last slot.
