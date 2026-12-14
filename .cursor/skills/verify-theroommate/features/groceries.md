# Groceries

Every room page has a `Grocery List` card for all members, whatever their role. Roommates pick a list, add items with an optional quantity and estimated price, mark items bought with the price actually paid (or undo that), remove items, attach receipt details, and see `Spent`, `Estimated remaining` and a `Cost by requester` breakdown. Only the head roommate can archive a list, and only the adder or the head roommate can remove an item.

## Sub-features

- `groceries-view` shows `Weekly groceries · Active` on Oak Street with `Oat milk`, `Coffee beans`, `Dish soap` under `To buy`, `Eggs` and `Spinach` under `Bought`, `Spent` `$6.78` and `Estimated remaining` `$20.24`.
- `groceries-add` adds `Bananas` (estimate `1.29`) under `To buy`; it is still there after a reload.
- `groceries-buy` marks `Oat milk` bought at `5.25`; it moves to `Bought` with `Bought by Maya Patel` and `Spent` becomes `$12.03`.
- `groceries-undo` marks `Oat milk` not bought again; `Spent` returns to `$6.78`.
- `groceries-remove` removes `Dish soap` (added by Jordan; Maya is head roommate in Oak Street).
- `groceries-receipt` attaches an image with `Receipt total` `23.10`; the file name, `$23.10` and `Attached by Maya Patel` are listed under `Receipts`.
- `groceries-complete` marks the list done with `Mark Shopping Done`; the picker reads `Weekly groceries · Completed` and the add-item form is gone.
- `groceries-roles` in Cedar House (Maya is a roommate) has no `Archive List` button and no remove button on `Lemonade` (`Added by Former roommate`).

## How to get to it (user POV)

- Choose `Rooms` in the header, then the `Oak Street` card. The `Grocery List` card sits under the members, utilities and chores.
- Open `http://localhost:3100/rooms/room-oak-street` (or `/rooms/room-cedar-house`) directly.

## Driving it with verify-theroommate

Preconditions:

- `doctor: ok`.
- Demo launched from `/login` with the seed untouched (or `Reset Demo Data` chosen first).
- For `groceries-receipt`, a small PNG or JPEG on disk (any image; for example one of the `artifacts/*/*.png` proofs).

- **View.** `goto:/rooms/room-oak-street` then `wait:Grocery List`. The picker (accessible name `Grocery list`) shows `Weekly groceries · Active`. `wait:Spent` and `wait:$6.78`; `Cost by requester` lists `Jordan Lee` `$3.79` and `Maya Patel` `$2.99`.
- **Add.** `fill:Item name=Bananas`, `fill:Estimated price=1.29`, `click:Add Item`, then `wait:est. $1.29`. `goto:/rooms/room-oak-street` again and `wait:Bananas`: it persisted.
- **Buy.** `click:Mark bought: Oat milk`; the `Price paid for Oat milk` input is pre-filled with `4.99`. `fill:Price paid for Oat milk=5.25`, `click:Confirm`, then `wait:$12.03`. The `Bought` group lists `Oat milk` with `Bought by Maya Patel`.
- **Undo.** `click:Mark not bought: Oat milk`, then `wait:$6.78`.
- **Remove.** `click:Remove Dish soap`, then `absent:Dish soap`.
- **Receipt.** `upload:Receipt file=<path to an image>`, `fill:Receipt total=23.10`, `click:Attach Receipt`, then `wait:Attached by Maya Patel` and `wait:$23.10`.
- **Complete.** `click:Mark Shopping Done`, then `wait:Weekly groceries · Completed` and `absent:Add Item`.
- **Roles.** `goto:/rooms/room-cedar-house`, `wait:Lemonade`, `wait:Added by Former roommate`, `absent:Archive List`. The accessibility snapshot has `Remove Charcoal` but no `Remove Lemonade`.
- **Proof.** `snap:` after Buy and after Roles into `artifacts/groceries/`, plus a reload view after Add. `notes.txt` names the sub-feature ids and the entry point `/rooms/room-oak-street`.

## Gotchas

- Receipts keep metadata only (name, size, type, total). After a reload the file name is listed but no image is shown, by design: localStorage cannot hold the file.
- drive.mjs `click:` matches exact button text or aria-label. The per-item buttons read `Bought`, `Undo` and `Remove` on every row, so click them by aria-label (`Mark bought: Oat milk`, `Mark not bought: Oat milk`, `Remove Dish soap`, `Remove receipt <file>`).
- `Delete List` needs a second click on `Confirm Delete`; there is no browser dialog.
- An invalid price (for example `cheap` or `-3`) shows `Enter a price like 4.99` and sends nothing.
- The card sits below the 900 px viewport, so `snap:` screenshots of the room page do not show it. Use the `.aria.txt` snapshot as the proof, or a taller viewport.
- Changes persist in this browser's localStorage. Choose `Reset Demo Data` for the seed totals above.
