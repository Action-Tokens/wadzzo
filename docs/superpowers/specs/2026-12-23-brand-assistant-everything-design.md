# Brand assistant, part 2: everything from the chat

Owner's words (2026-12-23): "I want to create everything from chatting, by selecting a card or
an option or by command, the full process for all the actions: hunt update, create or delete,
create pin, update pin, hotspot, shop items, everything." And: "everything that a brand can do by
the form, the AI agent can do." Wallet steps: "Sign inside the chat."

Part 1 (commit 4c36d054, docs/assistant) built the chat on every page, the tap-the-map cards,
hunts made in the chat and the brand's portal functions (the "engine": an allow-list, read as the
brand, changes confirmed on a card).

## Intent

A brand never needs a form or a floating panel: they say what they want (or tap a starter), the
assistant asks with options, shows one card with everything filled in and editable, and the brand
presses one button. Only for the brand's own things.

## Goals

- Every brand form's change is in the catalogue, confirmed on a card.
- A `run_action` card shows the function's fields as editable boxes (text, long text, number,
  yes/no, choice, date, picture upload), not a read-only list.
- Hunts: change the name, clues and end date; send for review; end; copy; delete.
- Actions that need the brand's wallet run on the card in the browser, with the same routines the
  forms use (create, the wallet signs, confirm), starting with new store items.
- The assistant stops sending people to pages for anything it has a card for.

## Non-goals

- Admin pages and acting for other brands (admins keep the forms; the engine stays off for them).
- AI provider keys, MCP tokens, sign-in, deleting the brand, notifications to all fans.
- Moving money out of the brand's wallet (send assets, payouts, swaps): left out on purpose;
  the owner can ask for it later.
- Fan-side actions (buying, liking, following, claiming).

## Anti-goals

- A card that changes another brand's thing. Every function that takes ids keeps its cross-brand
  test row; a function whose ownership check fails the test is fixed or left out.
- A card that shows raw JSON or ids.
- A change made without the brand pressing the button.

## Approaches considered

1. **Grow the catalogue, generate card fields from each function's input (chosen).** One card
   type covers every form; adding a function is one entry plus a test row. Fields come from the
   same zod input the form uses, so the rules match.
2. A hand-made card per form. Nicer per card, but about 80 cards to write and keep in step with
   the forms; slow and drifts.
3. Run the forms' mutations straight from the browser card for everything. Simplest wiring, but
   gives up the server-side checks the engine adds (brand-only, allow-list, re-check at confirm).
   Used only where the wallet must sign in the browser (approach for wallet actions).

## Decisions

- `CardField` list made on the server from the function's JSON Schema (`cardFields`): ids and
  `creatorId` hidden; a URL field named like image/thumbnail/cover/logo/picture/avatar becomes a
  picture upload; strings over 300 characters become long text; enums become choices; ISO dates
  become date pickers; nested objects and lists are shown as a summary, not editable.
- The card's edits come back as `edits.input` and replace those keys; the server checks the
  merged input again (`checkInput`) before it runs.
- Hunt edits use a built-in `update_hunt` card (name, clue per spot, end date), because the hunt
  save takes the whole hunt; end, copy, delete and send-for-review are catalogue entries.
- Wallet actions: catalogue entries marked `wallet: true`. The server only checks and proposes;
  the card runs the browser routine and then reports the result (`agent.finishInBrowser`), which
  the server accepts only for a pending wallet proposal of that brand.
- Testing data answers needs a brand account that is not an admin. Locally: with the owner's yes,
  remove the Admin row of the local test account for the test, then put it back.

## Left to the builder

- Which list function each change's card links to for picking ids (the AI already reads them).
- Exact copy of field labels (from the field name in plain words, as part 1's InputRows does).
