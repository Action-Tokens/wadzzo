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

| Rule           | Value                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spots          | 2 to 25 (the maker suggests 5 to 9), all required                                                                                                                                                              |
| Spot order     | **In order** (1 → 2 → 3, the default) or **Any order**, picked on Details; a live hunt can't change it. Each spot's `lockReason` follows it, on the AR site and in the app (`order` on `/hunts` and `/trails`) |
| Name           | 22 characters at most (it is written on the paper map)                                                                                                                                                         |
| Clue           | required for every spot, 280 characters at most                                                                                                                                                                |
| Cover          | any picture; the middle 4:3 is shown and cut                                                                                                                                                                   |
| Reward         | optional (**No reward** is the default for a new hunt), one, given once per fan who finishes                                                                                                                   |
| Spots are pins | every spot is a new public pin (`LocationGroup`) owned by the hunt; it can't be edited, moved or deleted as a pin                                                                                              |
| Auto-collect   | off: spots are taken in the camera view                                                                                                                                                                        |
| Safety line    | "Look up as you walk, and only go where it is open and safe." (hunt page)                                                                                                                                      |

**Lifecycle:** Draft → Live → Ended. **No review:** Publish makes a hunt live straight away (fans
see it from its start date); since 2026-12-24 nothing is sent to admins. Hunts still In review from
before stay in the admin queue (approve or send back with a note); saving one takes it back to
draft, and publishing it makes it live. **Live hunts are locked**: only the clues, the
description and a later end date can change, because anything else would re-cut fans' puzzles. For
anything else, duplicate the hunt. Ending hides the spots; fans who joined keep their pieces and can
still open the hunt.

## For the brand (`apps/brand`)

**How many fans can play** (Details step, and on the chat's hunt card): no limit by default, or a
number (`Hunt.maxPlayers`, null = no limit). Once that many fans have joined (pressed Start or
collected a spot), a new fan is refused "This hunt is full" (`assertHuntRoom`, checked by Start and
by every collect through `assertHuntCollectable`); fans already playing carry on. It may change
while live, but not below the fans already playing. Production needs
`packages/db/prisma/sql/2026-12-24-hunt-max-players.sql` after the deploy.

Every saved hunt is drawn on the brand's map all the time (`hunts-on-map.ts`,
`hunts-on-map-layer.tsx`): a blue start flag, the dashed line through its spots, and each spot as
its numbered puzzle piece (the end marked ✕) showing its part of the cover, else the brand's
picture, else the platform logo (`piecePicture`); the plain pins under its spots are hidden. Tapping
one opens that hunt in the maker, which then draws it itself.

Hunts are made on the brand's map (`/pins`), not on pages of their own. **Hunt** (top right of the
map, beside Hotspot and New pin) opens the **Hunts** card on the left: **New hunt**, then the brand's hunts
with their state, fans who joined and rewards left, each with its menu (How it's going, Duplicate,
End hunt, Delete). Opening one turns the card into the maker, and its start, spots, lines and
drawings are placed on the same map, with the hunt's tools above it and what to do next below.
While a hunt is open, a click on the map (or on one of the brand's pins, or **Spot here** on a
searched place) goes to the hunt: New pin, Draw hotspot and templates step aside, and the hunt's
own saved spots are not drawn twice. Closing it (✕, or ← back to the list) asks first if there
are unsaved changes. The address follows the card (`/pins?hunts=1`, `/pins?hunt=<id|new>`), so a
reload opens it again; the old `/pins/hunts` links redirect there. The maker has four **steps**,
like every other map panel (see "Step panels" below): Map, Details, Spots, Reward. **Next** checks
the step first and lists what is missing in red (a box with its own error, like the name, shows it
under the box instead). The last step holds **Save draft** and **Create map** / **Publish**;
an already saved hunt shows **Save draft** on every step.

- **Map:** drag the start, spots and the end; drag the dot on a line to bend it; add drawings
  (tree, house, hills, water, ship, puzzle piece); undo/redo. The paper preview redraws as you work.
  **Create map** draws the picture and uploads it. If the map changes later, it has to be created
  again before publishing.
- **Details:** title (required), description, cover (required), **Spot order** (In order / Any
  order), start and end dates. Name and description have **Write with AI** inside their box (once
  there is text: ✦ to rewrite it, and undo); the cover has **Generate** (AI image). After upload the
  cover box shows the cover cut into the hunt's puzzle, with **Replace** and remove on top. Hunts
  are walked: there is no way-of-getting-around choice, and the time shown is walking time.
- **Spots:** for each spot a name, an image and a clue (✦ **Write empty ones** asks AI for missing
  clues). Spots have no pin look: on every map (brand and fan) each spot is its own **puzzle piece**,
  cut from the cover (the brand's image until a cover is uploaded), with its number on it; the end
  has a red ✕. In the camera view it is a 3D puzzle piece too, never a coin.
- **Reward:** three choices.
  - **No reward:** fans finish the puzzle; nothing to claim.
  - **An item from your store:** pick one of the brand's items and how many can be claimed (never
    more than the copies the item may have: the box says so, and the server refuses more).
  - **Upload new:** an Image, Video, Audio or 3D file, a thumbnail (PNG or JPG under 1 MB), a name,
    a short code (4 to 12 letters, unique for the brand) and how many can be claimed. **Create reward
    item** makes the item on Stellar the same way the Store's New item does (the wallet signs, about
    1 XLM once); it is made **not for sale**, so it stays out of the market. Then the choice turns
    into "An item from your store" with the new item picked.
    A reward problem stops **Publish** but not **Save draft**. While a reward item is being
    made, the hunt holds still (no switching choice, step or hunt) so the item lands on this hunt.

**Publish** (`submit`) needs 2 to 25 spots, a cover, a clue for every spot, an up-to-date map
picture and an end date in the future, then runs the same steps as an approval (`goLive`: Live,
`publishedAt`, the reward approved). The admin page `/admin/hunts` is out of the admin menu (open it by
address); it only holds hunts sent for review before then: real map with exact spots, clues, cover and paper map; approve or send back.

## For the fan (`apps/ar`)

1. **Find:** the normal map shows live hunts (when zoomed in): each spot a numbered puzzle piece cut
   from the cover (a tick once found), the dashed route and a flag at the start. `/hunts` lists them (Near you / Mine). Looking needs no sign-in.
2. **Open:** `/hunts/[id]` shows the paper map with progress, distance, time and reward.
   **Start hunt** asks for sign-in. **Directions** leads to the start. Tapping a spot on the map opens
   its hunt.
3. **AR:** the next spot is a 3D puzzle piece whose face is its part of the hunt's cover, or the
   brand's picture, or the platform logo; it has no coin and no round badge. Its clue shows at the top. Only the next piece shows; a
   hunt spot is never drawn as a coin, even before the hunts have loaded (the pin list marks each
   hunt spot with `hunt`: `{ id, title, position, total }`). Regular drops stay coins, in the same
   camera view. A found spot opened again from the collection shows as its piece.
   On the web the map is closed until **Hunt map** (bottom right) is pressed. With several hunts joined
   here, the button counts them and the map has a switch; the one chosen is dug first. A regular pin on
   a hunt's spot is collected with its own button at any time, while the hunt's words lead to the
   shovel; collecting it doesn't leave the camera.
   In an **In order** hunt only the next spot can be captured: later spots read **Locked**, don't
   buzz and aren't "in range"; the next spot's card offers **Capture in AR**. In an **Any order**
   hunt every spot not yet found is open, and "next" is the nearest one. Hunt spots are never
   auto-collected; regular auto-collect drops next to them still are.
4. **Collect:** the piece flies into the corner puzzle (tap it to see it large). Collecting the first
   spot of a hunt the fan hasn't started joins it.
5. **Finish:** the finish sheet shows the whole picture and the reward (**Send it to my wallet**).

Old links `/trails` and `/trails/[id]` redirect to `/hunts`.

## Data (`packages/db`)

`Hunt` (title, description, cover, `huntMap` = what the paper map was drawn from, `mapImage`, `path`,
`order`, dates, status, bounds, optional reward group), `HuntStop` (position, clue, `locationGroupId`),
`HuntRun` (one fan's run: started, completed, reward consumer). `LocationGroup.huntOwnerId` marks a
spot's pin.

The rename from trails is two SQL steps:

1. `packages/db/prisma/sql/2026-12-21-treasure-hunts.sql`: run **before** deploying. Renames the
   tables and columns, adds the new ones, and leaves stand-in views under the old names so the code
   running now keeps working.
2. `packages/db/prisma/sql/2026-12-21-treasure-hunts-cleanup.sql`: run **after** the deploy works.
   Drops the stand-in views.

`packages/db/prisma/sql/2026-12-23-hunt-no-mode.sql` drops `Hunt.mode` (walk / bike / drive): run it
only **after** the code without it is live. The mobile `/trails` reply still sends `mode: "WALK"` for
app builds already on phones.

## API (`packages/api`)

| Where                                                                              | Procedures                                                                                                                                       |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Brand `maps.hunt` (`brand/routers/maps/hunt.ts`, logic in `brand/server/hunts.ts`) | `list`, `get`, `save` (whole hunt at once), `submit`, `end`, `duplicate`, `delete`, `assist`, `stats`; admin: `reviewQueue`, `approve`, `reject` |
| Fan `hunts` (`ar/routers/hunts.ts`)                                                | `nearby`, `inArea` (map view), `get`, `mine`, `start`, `claimReward`                                                                             |

**Mobile** (`/api/mobile/v1`, `ar/mobile/routes.ts`): `/hunts…` answers with the fan shape above, and
`/trails…` stays for older app builds with the old trail shape (`ar/mobile/trail-shape.ts`). The
mobile app has the same hunt screens, map and digging (`apps/mobile/src/components/hunts`,
`apps/mobile/src/components/ar/DigSite.tsx`). See `apps/mobile/docs/02-api.md`.

**AI:** the ✦ clue writer is `maps.hunt.assist` (`brand/server/ai/hunt-assist.ts`). The map agent has
no hunt tools; old chats' `create_trail` / `update_trail` cards only explain that trails became hunts.

## Code

| Part                                | Where                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------ |
| Rules and limits                    | `packages/schemas/src/hunt.ts`                                           |
| Jigsaw cut                          | `packages/geo/src/puzzle.ts`                                             |
| Paper layout, picture key           | `packages/geo/src/hunt-paper.ts`                                         |
| Route lines, bends, distance        | `packages/geo/src/hunt-geometry.ts`                                      |
| Maker, list, reward upload          | `apps/brand/src/features/hunts/`                                         |
| Admin review                        | `apps/brand/src/features/admin/hunts-page.tsx`                           |
| Fan pages                           | `apps/ar/src/app/(shell)/hunts/`                                         |
| Paper map, puzzle, map lines, cards | `apps/ar/src/components/hunts/`                                          |
| AR hunt map, its button, puzzle     | `apps/ar/src/components/ar/HuntPanel.tsx`                                |
| 3D piece                            | `apps/ar/src/lib/ar/webgl/puzzlePiece.ts` (an option of `ArPinObject3D`) |

## Tests

`pnpm vitest run` in `packages/geo`, `packages/schemas`, `packages/api`, `apps/brand`, `apps/ar`.
The database tests (`packages/api/src/brand/__tests__/hunts.db.test.ts`) run only when
`HUNT_TEST_DATABASE_URL` points at a throwaway database; CI skips them.

## Step panels

Every floating panel on the map (New pin, Edit pin, New hotspot, Edit hotspot, the hunt maker) is
split into steps with a segmented progress bar at the bottom, **Back** and **Next**. Next checks only
that step's boxes (`apps/brand/src/features/pins/step-fields.ts`, guarded by `step-fields.test.ts`);
the create button sits on the last step. Edit panels show **Save changes** on every step, and every
step can be opened from the bar. Boxes follow one look (`Field` in `apps/brand/src/ui/form-page.tsx`):
a required box has a stronger border and a **Required** tag, an optional one a grey "(optional)", and
a box with a problem turns red with the message under it. For half a second after a step opens, its
main button ignores clicks, so a double-click on Next never presses Create on the next step.

## Known limits

- Lines of a hunt crossing the date line may draw wrong on the live map.
- Hunts show on the fan map only when zoomed in.
- Not yet tried outdoors on real phones.
