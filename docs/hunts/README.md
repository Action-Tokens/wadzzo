# Treasure hunts

A **treasure hunt** is a scavenger hunt a brand draws on the map. The brand drops 2 to 25 **spots**,
writes a clue for each one and uploads a cover picture. We draw a one-time **paper map** (start,
numbered spots, the end, dashed lines and small drawings) and cut the cover into a **jigsaw** with one
piece per spot. In the AR view each spot is a puzzle piece instead of a coin. Collecting it adds the
piece to the puzzle in the bottom-right corner. The last piece finishes the picture and opens the
optional reward.

Hunts replace the old, hidden **trails** (renamed everywhere, the database included).
Design: [`docs/superpowers/specs/2026-12-21-treasure-hunt-design.md`](../superpowers/specs/2026-12-21-treasure-hunt-design.md).

## Rules

| Rule | Value |
| --- | --- |
| Spots | 2 to 25 (the maker suggests 5 to 9), all required, collected **in order** |
| Name | 22 characters at most (it is written on the paper map) |
| Clue | required for every spot, 280 characters at most |
| Cover | any picture; the middle 4:3 is shown and cut |
| Reward | optional, one, given once per fan who finishes |
| Spots are pins | every spot is a new public pin (`LocationGroup`) owned by the hunt; it can't be edited, moved or deleted as a pin |
| Auto-collect | off: spots are taken in the camera view |
| Safety line | "Look up as you walk, and only go where it is open and safe." (hunt page) |

**Lifecycle:** Draft → In review → Live → Ended (or sent back to draft with a note). Saving a change
while in review takes the hunt back to draft. **Live hunts are locked**: only the clues, the
description and a later end date can change, because anything else would re-cut fans' puzzles. For
anything else, duplicate the hunt. Ending hides the spots; fans who joined keep their pieces and can
still open the hunt.

## For the brand (`apps/brand`)

Hunts are made on the brand's map (`/pins`), not on pages of their own. **Hunt** (top right of the
map, beside Hotspot and New pin) opens the **Hunts** card on the left: **New hunt**, then the brand's hunts
with their state, fans who joined and rewards left, each with its menu (How it's going, Duplicate,
End hunt, Delete). Opening one turns the card into the maker, and its start, spots, lines and
drawings are placed on the same map, with the hunt's tools above it and what to do next below.
While a hunt is open, a click on the map (or on one of the brand's pins, or **Spot here** on a
searched place) goes to the hunt: New pin, Draw hotspot and templates step aside, and the hunt's
own saved spots are not drawn twice. Closing it (✕, or ← back to the list) asks first if there
are unsaved changes. The address follows the card (`/pins?hunts=1`, `/pins?hunt=<id|new>`), so a
reload opens it again; the old `/pins/hunts` links redirect there. The maker has four tabs:

- **Map:** drag the start, spots and the end; drag the dot on a line to bend it; add drawings
  (tree, house, hills, water, ship, puzzle piece); undo/redo. The paper preview redraws as you work.
  **Create map** draws the picture and uploads it. If the map changes later, it has to be created
  again before review.
- **Details:** name, description, cover, activity, start and end dates.
- **Spots:** for each spot a name, an image, a clue (✦ **Write empty ones** asks AI for missing
  clues) and a **Pin look**: the same editor as any pin, so a built-in shape, the brand's own shapes
  from Pin shapes (including **New shape**, which opens Pin Studio to draw, trace an image or make one
  with AI), the picture inside and the colour. A new spot copies the look of the one before it;
  **Use for every spot** gives all spots one look. The look is how the spot shows on maps; in the
  camera view it is always a puzzle piece showing the spot's picture, never a coin.
- **Reward:** one asset, how many can be claimed.

**Send for review** needs 2 to 25 spots, a cover, a clue for every spot, an up-to-date map picture and
an end date in the future. Admins review at **Admin › Hunt review** (`/admin/hunts`): real map with
exact spots, clues, cover and paper map; approve or send back with a note.

## For the fan (`apps/ar`)

1. **Find:** the normal map shows live hunts (when zoomed in): numbered spots, the dashed route and a
   flag at the start. `/hunts` lists them (Near you / Mine). Looking needs no sign-in.
2. **Open:** `/hunts/[id]` shows the paper map with progress, distance, time and reward.
   **Start hunt** asks for sign-in. **Directions** leads to the start. Tapping a spot on the map opens
   its hunt.
3. **AR:** the next spot is a 3D puzzle piece whose face is the spot's own picture, cut out in the
   piece's shape (no coin, no round badge). Its clue shows at the top. Only the next piece shows; a
   hunt spot is never drawn as a coin, even before the hunts have loaded (the pin list marks each
   hunt spot with `hunt`: `{ id, title, position, total }`). Regular drops stay coins, in the same
   camera view. A found spot opened again from the collection shows as its piece.
   On the map, only the next spot can be captured: later spots read **Locked**, don't buzz and
   aren't "in range"; the next spot's card offers **Capture in AR**. Hunt spots are never
   auto-collected; regular auto-collect drops next to them still are.
4. **Collect:** the piece flies into the corner puzzle (tap it to see it large). Collecting the first
   spot of a hunt the fan hasn't started joins it.
5. **Finish:** the finish sheet shows the whole picture and the reward (**Send it to my wallet**).

Old links `/trails` and `/trails/[id]` redirect to `/hunts`.

## Data (`packages/db`)

`Hunt` (title, description, cover, `huntMap` = what the paper map was drawn from, `mapImage`, `path`,
mode, dates, status, bounds, optional reward group), `HuntStop` (position, clue, `locationGroupId`),
`HuntRun` (one fan's run: started, completed, reward consumer). `LocationGroup.huntOwnerId` marks a
spot's pin.

The rename from trails is two SQL steps:

1. `packages/db/prisma/sql/2026-12-21-treasure-hunts.sql`: run **before** deploying. Renames the
   tables and columns, adds the new ones, and leaves stand-in views under the old names so the code
   running now keeps working.
2. `packages/db/prisma/sql/2026-12-21-treasure-hunts-cleanup.sql`: run **after** the deploy works.
   Drops the stand-in views.

## API (`packages/api`)

| Where | Procedures |
| --- | --- |
| Brand `maps.hunt` (`brand/routers/maps/hunt.ts`, logic in `brand/server/hunts.ts`) | `list`, `get`, `save` (whole hunt at once), `submit`, `end`, `duplicate`, `delete`, `assist`, `stats`; admin: `reviewQueue`, `approve`, `reject` |
| Fan `hunts` (`ar/routers/hunts.ts`) | `nearby`, `inArea` (map view), `get`, `mine`, `start`, `claimReward` |

**Mobile** (`/api/mobile/v1`, `ar/mobile/routes.ts`): `/hunts…` answers with the fan shape above, and
`/trails…` stays for older app builds with the old trail shape (`ar/mobile/trail-shape.ts`). The
mobile app itself has no hunt screens yet. See `apps/mobile/docs/02-api.md`.

**AI:** the ✦ clue writer is `maps.hunt.assist` (`brand/server/ai/hunt-assist.ts`). The map agent has
no hunt tools; old chats' `create_trail` / `update_trail` cards only explain that trails became hunts.

## Code

| Part | Where |
| --- | --- |
| Rules and limits | `packages/schemas/src/hunt.ts` |
| Jigsaw cut | `packages/geo/src/puzzle.ts` |
| Paper layout, picture key | `packages/geo/src/hunt-paper.ts` |
| Route lines, bends, distance | `packages/geo/src/hunt-geometry.ts` |
| Maker, list, spot look | `apps/brand/src/features/hunts/` |
| Admin review | `apps/brand/src/features/admin/hunts-page.tsx` |
| Fan pages | `apps/ar/src/app/(shell)/hunts/` |
| Paper map, puzzle, map lines, cards | `apps/ar/src/components/hunts/` |
| AR overlay (clue, corner puzzle) | `apps/ar/src/components/ar/HuntOverlay.tsx` |
| 3D piece | `apps/ar/src/lib/ar/webgl/puzzlePiece.ts` (an option of `ArPinObject3D`) |

## Tests

`pnpm vitest run` in `packages/geo`, `packages/schemas`, `packages/api`, `apps/brand`, `apps/ar`.
The database tests (`packages/api/src/brand/__tests__/hunts.db.test.ts`) run only when
`HUNT_TEST_DATABASE_URL` points at a throwaway database; CI skips them.

## Known limits

- Lines of a hunt crossing the date line may draw wrong on the live map.
- Hunts show on the fan map only when zoomed in.
- Not yet tried outdoors on real phones.
