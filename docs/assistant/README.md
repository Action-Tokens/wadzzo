# Brand assistant

The chat in the brand portal ("Ask" on every brand page, "Ask the map" on Pins › Map). It helps one
brand with its own things: dropping pins, hotspots and hunts on the map, and (for the brand itself)
its store, posts, events, redeems, AI credits, layers and more. Nothing changes until the brand
presses a button on a card.

Design: `docs/superpowers/specs/2026-12-23-brand-assistant-design.md` (part 1, the base).

## What the brand sees

- **Where:** a floating button on every brand page (`features/agent/placement.ts`: not on
  onboarding, admin pages or the full-screen map editor). On `/pins` and `/admin/maps` the map
  mounts its own, so results show on the map.
- **Start:** three big buttons — 📍 Drop pins, ⭕ Make a hotspot, 🧩 Make a hunt — then a few
  starter questions for the page (`assistant/suggestions.ts`). Each button sends a sentence and
  the assistant leads, one question at a time, always as a card.
- **Working in:** a chip under the title shows the picked layer, or Regular drops. New pins,
  hotspots and hunts go there; lists stay in it unless the brand says "all layers". A line "Now
  working in …" appears when the layer changed since the last message.
- **Tap the map:** a card asks the brand to tap places (`pick_on_map`). On another page it opens
  the map. While picking, the map shows a small bar: n of max, Use this, Undo, Cancel. The taps
  are numbered on the map. The answer is saved on the card; the AI's history note carries the
  points.
- **Open a page:** a big button to a portal page (`open_page`), for anything done there (wallet
  signing, or not in the catalogue). Only the portal's own paths (`isInternalHref`).
- **Hunts (for now):** the brand picks how many spots, taps the start and each spot, then "Open the
  hunt maker" opens a new hunt with them placed (`hunt-handoff.ts`). To be replaced by a hunt card
  inside the chat (owner's decision, 2026-12-23).

## The brand's portal functions (the "engine")

The task server can't load the portal's API, so it asks the brand app:
`POST /api/agent/act` (`packages/api/src/brand/rest/agent-act.ts`) with
`Authorization: Bearer AGENT_ACTION_SECRET` and the running job's id. The route checks, in order:
the secret; the job is a running `agent_run`; its conversation is on this app's platform; the
person chatting is the brand itself and not an admin (`mayUseEngine`). Then:

- `find` — functions matching plain words (`assistant/find.ts`), best first, the page's area
  breaking ties;
- `shape` — a function's input as JSON Schema;
- `run` — a read runs as the brand and returns its data; a change is only checked and comes back
  as `{ change }`. The task server turns it into a `run_action` proposal card; it runs when the
  brand confirms (`agent.confirm` → `executeAction` → `runCatalogue(…, { allowChange: true })`,
  re-checking that the person is the brand itself).

The AI gets two tools for this, `find_actions` and `run_action`
(`apps/express-wadzzo/src/agent/tools/engine.ts`), only when the job's payload says `engine: true`.
Admins acting for a brand never get them: admins pass every brand's ownership checks.

### The catalogue (`packages/api/src/brand/assistant/catalogue.ts`)

An allow-list. To add a function:

1. It must act only on the signed-in brand. If it takes ids or a brand id (`takesIds: true`), add
   a row to `CROSS_BRAND` in `assistant/__tests__/cross-brand.db.test.ts`: brand A's call with
   brand B's ids must be refused (for its ownership, not a bad input) or return nothing of B's.
2. Never: admin, sign-in, tokens, AI keys, wallet-signed or payment functions, the payout or
   storage wallet, deleting the brand, notifications to all fans.
3. Give it a plain `title`, `words` people use, its `area`, and `danger: true` if it deletes,
   spends or ends something (red confirm button).

### Privacy (`assistant/privacy.ts`)

Results pass `hideFanIdentity` and `trimLists` before the AI sees them: emails, usernames, phones
and wallet keys are dropped; a name or address only from a person (an object with an email,
username, user id, picture or wallet beside it, or under a key like `users`, `fans`,
`collectors`); emails and Stellar keys inside text are masked; lists keep 50 items plus
`{ more: n }`.

## Settings

| Name                  | Where                          | What                                                                                                                                                              |
| --------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENT_ACTION_SECRET` | brand apps **and** task server | The same value, at least 32 characters (`openssl rand -hex 32`). Without it the assistant still chats and drops pins, but can't use the brand's portal functions. |
| `AGENT_ACTION_URL`    | task server (optional)         | Where the brand app is, e.g. `http://localhost:3000`. Default: the platform's `brandUrl`.                                                                         |

## Tests

- `pnpm --filter @wadzzo/api exec vitest run src/brand/assistant` (catalogue, search, privacy,
  answers, starter questions).
- With a local test database (`docs/hunts/README.md`, Tests) and `HUNT_TEST_DATABASE_URL`:
  `cross-brand.db.test.ts`, `agent-act.db.test.ts`, `agent-run-action.db.test.ts`.
- Task server: `tools/engine.test.ts`, `tools/ui.test.ts`, `layer.test.ts`, `store.test.ts`.
- Brand app: `placement.test.ts`, `map-pick.test.ts`, `hunt-handoff.test.ts`.
