# Treasure hunt: a scavenger hunt with a paper map and an AR puzzle

Status: **approved by the owner on 2026-12-21** (revised the same day: spots, routes
and dashed lines are public, and "trail" is renamed to "hunt" everywhere). Nothing is built yet.

Demo the owner tried and agreed to: https://claude.ai/artifact/8qnctNQdetNPyhaKDsrHQX (private).
It is a throwaway, and none of its code has to be kept. It still shows hidden spots, the cold / warm /
hot meter and hints: this document replaces those.

## Why

Brands want people to come to real places. Map trails (`docs/trails`) were built for that and then
hidden on 2026-11-13. The owner wants them back in a scavenger hunt style, with AR at its centre:
fans follow a route, collect a puzzle piece at each spot, and finish a picture.

## What the owner asked for

1. A scavenger hunt built from the old trail feature, with the AR view changed to suit it. Trails are
   gone, so the feature is called **Hunt** everywhere.
2. An old-paper mini map with a start, spots, an end and a dashed direction line. The brand makes it
   **once**, with map tools, when creating the hunt. It is saved to S3, so anyone can see it and start.
3. The brand uploads a cover image. It is cut into a jigsaw with one piece per spot, for any number
   of spots, and always fits.
4. In AR a spot shows as a **puzzle piece, not a coin**, with the pin's image on top.
5. When a fan is at a hunt they joined, the bottom-right corner shows the puzzle filling in, in order.
6. **Spots are public pins, and the route and its dashed lines show publicly on the normal map.**

## Goals

- A brand makes a hunt without help: place spots, write clues, upload a cover, create the map, send
  for review.
- A fan finishes a hunt on the AR website from a phone browser.
- Anyone can see a live hunt on the normal map, spots and dashed route included, without signing in.

## Not in the first version

The mobile app (phase 2), quiz questions at a spot, prizes part-way, teams, leaderboards, photo
challenges and AI agent tools for hunts. Regular trails are not coming back.

## What would make it a failure

- Fans get stuck with no way forward.
- The puzzle can't be finished because one spot ran out, expired or was removed.
- A hunt shows publicly before an admin has approved it.

## Approaches considered

| Approach | For | Against |
| --- | --- | --- |
| **A. Turn trails into hunts and rename them (chosen)** | Reuses public stops, order lock, runs, review, reward, stats. One feature, one name | A wide rename first |
| B. Hunts as a second kind beside trails | No rename | Keeps a dead feature and two names for one thing |
| C. New hunt tables and code | Clean start | Rewrites most of the trail code and its review flow |

For the map picture:

| Approach | For | Against |
| --- | --- | --- |
| **A. Place on Mapbox, save our own drawing (chosen)** | One fast picture for everyone; the treasure map look | We draw it ourselves |
| B. Save a picture of the Mapbox map | Real streets | Not allowed: Mapbox Product Terms (October 2026) 2.8.1 |
| C. Live Mapbox map for every fan | Always current | Slower, a paid map load per fan, not the look asked for |

## How it works for the brand

New pages: **Drops › Hunts** (`/pins/hunts`: list) and a full-screen maker (`/pins/hunts/new`,
`/pins/hunts/[id]`). They replace the hidden trail pages.

```
┌ Mapbox map ───────────────────────────┬ Panel ───────────────┐
│ [Move][Add spot][tree][house][…]  + − │ Map · Details · Clues │
│   ⚑- - -①                             │ Reward                │
│          ¦- - -②                      │ ┌ paper preview ────┐ │
│                 ¦- - -✕               │ │  live, as you work│ │
│ End, spot 3 of 3 [Earlier][Delete]    │ └───────────────────┘ │
└───────────────────────────────────────┴ [Create map] [Review]─┘
```

- **Map:** drag the start, spots and the end. The newest spot is the end. Drag the dot on a line to
  bend it. Add drawings (tree, house, hills, water, ship). Undo. The preview redraws as they work.
- **Details:** name (22 characters at most, it is written on the map), description, cover image
  (cropped to 4:3), activity, start and end dates.
- **Clues:** for each spot a name, an image and a **clue** (required): a line about what to look for
  there. Today's AI helper can write them. The panel shows how the cover will be cut.
- **Reward:** one optional finishing reward, as trails had it.
- **Create map** draws the picture, uploads it and saves the hunt. If the map changes afterwards the
  panel says so, and the hunt can't go to review until the map is created again.
- **Send for review** needs 2 to 25 spots, a cover, a clue for every spot, an up-to-date map
  picture and an end date in the future. The maker suggests 5 to 9 spots.

Admins review at **Admin › Hunt review** (`/admin/hunts`). They see the real map with exact spots,
the clues, the cover and the paper map, then approve or send back with a note.

**Once live, the hunt is locked:** spots, order, map, name and cover can't change, because that would
re-cut fans' puzzles. The brand can still correct a clue or description, extend the end date, or
end the hunt. For anything else they duplicate it.

## How it works for the fan (AR website)

1. **Find it.** The normal map shows every live hunt: numbered spots, the dashed route and a flag with
   its name at the start. `/hunts` also lists them, nearest first. No sign-in is needed to look.
2. **Open it.** The hunt page shows the paper map, spots, distance and reward. **Start hunt** asks for
   sign-in, so pieces are saved. **Directions** leads to the start.
3. **AR view.** The next spot shows as a puzzle piece with its distance and direction, like a coin
   does today. Its clue is at the top.
4. **Look.** The piece is a 3D jigsaw piece whose face is the spot's own picture, cut out in the
   piece's shape (changed 2026-12-22 at the owner's request: no round, coin-like badge). Regular
   drops stay coins.
5. **Collect.** The piece flies to the puzzle in the bottom-right corner and snaps in. The next spot's
   clue shows.
6. **Finish.** The last piece completes the cover and opens the reward.

Rules:

- **The corner puzzle** shows found pieces in colour, missing ones faint, and the current one
  outlined. Tapping it opens it full size.
- **When the hunt appears in AR:** opening the camera within the hunt's area turns it on by itself for
  a hunt the fan has joined and not finished. With several, the one opened last wins.
- **A fan who hasn't joined** still sees the first spot as a puzzle piece. Collecting it joins the hunt
  (the code already works this way) and the corner puzzle appears.
- **Order:** all spots are visible, but they are collected in order. Tapping a later one says
  "Collect spot 3 first". AR shows only the next piece.
- **Regular coins stay coins** beside the hunt, and collect as they do today.
- **Directions** to the next spot is always one tap away, using today's directions screen.
- **The paper map** shows every spot. Found ones get a green tick, the walked line turns green, and
  the current one is circled. This is drawn on top of the one saved picture.
- **Fallbacks:** no compass means drag to look, as today. No camera means the simulated view, as today.
- The hunt page carries one safety line: "Look up as you walk, and only go where it is open and safe."

## Trail becomes Hunt

"Trail" disappears from everything people see and from the code. The rename is its own first step and
changes no behaviour, so it can be checked alone.

| What | From | To |
| --- | --- | --- |
| Words on screen | Trail, stop | Hunt, spot |
| Pages | `/trails`, `/pins/trails`, `/admin/trails` | `/hunts`, `/pins/hunts`, `/admin/hunts` (old links redirect) |
| Models | `Trail`, `TrailStop`, `TrailRun` | `Hunt`, `HuntStop`, `HuntRun` |
| Routers | `trails`, `maps.trail` | `hunts`, `maps.hunt` |
| Files and functions | `trail-geometry.ts`, `assertTrailOrder`, … | `hunt-geometry.ts`, `assertHuntOrder`, … |
| Docs | `docs/trails` | `docs/hunts` |

The database is renamed too (`Trail` to `Hunt`, `TrailStop` to `HuntStop`, `TrailRun` to `HuntRun`,
`trailId` to `huntId`), in two steps so nothing breaks while the new version goes live:

1. **Before the deploy:** rename the tables, and leave stand-ins under the old names for the site that
   is still running. No rows change.
2. **After the deploy:** remove the stand-ins.

One old name stays: **the mobile API addresses `/api/mobile/v1/trails…`** keep working for apps already
installed on phones, with the same answers. New `/hunts` addresses sit beside them for new apps.

Old trails made before this have no paper map, so fans never see them. Before release, count them in
production and end them, with the owner's agreement. Their pins stay as ordinary pins.

Taken out with the old trail builder: "Snap to streets", whose Mapbox routes we may not store (Product
Terms 2.10.1), and the AI agent's trail tools. Routes saved in old trails are cleared when they are ended.

Below, code is called by its new name.

## The two ideas everything rests on

### 1. Hunt spots are ordinary public pins

Each spot is a pin (`LocationGroup` plus one `Location`), as trail stops were. So the map, search,
brand page, collecting, QR codes, the fan's collection and claims work with no new rules.

- `assertHuntOrder` already enforces the order for AR, auto-collect and QR.
- `recordHuntCollect` already joins the fan and marks the finish.
- `huntApprovalGate` already keeps the spots of a draft or in-review hunt off the fan map.
- Spots collect at the normal distance (75 m, plus today's GPS allowance), and never by themselves:
  auto-collect is off, so the fan sees the piece.
- Spots are made for the hunt, with no stock limit and no follow or tier gate, and run from its start to
  its end. An existing pin can't be used: it could run out or expire and leave a puzzle unfinished.
- Ending a hunt early takes its spots off the map. Fans keep the pieces they collected.
- The finishing reward stays a hidden pin, as today, and is claimed only by finishing.

Some public lists don't use the approval gate today, so a hunt still being made would show there:

| Where | Change |
| --- | --- |
| `brand/routers/widget.ts` (two pin queries) | Add the approval gate, and `hidden: false` (deleted pins can show there today) |
| `brand/routers/fan/creator.ts` (pin count, recent pins) | The same |
| `market/game/locations/index.ts` (old game list) | Add the approval gate |
| `market/game/locations/consume.ts` (old game collect) | Refuse hunt spots and hidden pins: it checks neither order nor distance |

### 2. The map is our own drawing

Mapbox is only the surface the brand works on. What we save is a picture we draw from the points the
brand placed: paper, dashed lines, drawings, name. It contains **no Mapbox image, street or route**.

- Lines are curves the brand bends, not streets. "Snap to streets" is never used for hunts, so no
  Mapbox route is stored. The same lines show on the normal map and on the paper map.
- It is drawn in the browser on a canvas at 1062 × 1800 and saved as **JPEG** (every browser can make
  it; the demo's PNG was 1.7 MB, target under 500 KB), through the existing S3 upload.
- The points, bends and drawings are stored too, so progress can be drawn on top and a draft reopened.

## Data

Additive SQL, safe to re-run, in `packages/db/prisma/sql/`. Edit the schema by hand (no
`prisma format`).

| Model | New field | Meaning |
| --- | --- | --- |
| `Hunt` | `huntMap Json?` | `{ v: 1, start, bends[], drawings[], pictureOf }` |
| `Hunt` | `mapImage String?` | The saved picture's URL. Fans see only hunts that have one |

- `bends[i]` is the offset of line *i* from its midpoint. Line 0 runs from the start to spot 1.
- `pictureOf` is a hash of everything the picture shows. The server works it out again, so a stale
  picture can't go to review.
- `path` holds the bent lines as points, so today's line drawing can show them. There is one section
  per spot (the first runs from the start to spot 1): `submitProblems` expects one fewer today.
- `order` is always `ORDERED`, every stop is `required`, and `layerId` is null. `distanceMetres`
  and `estMinutes` come from the drawn line plus 3 minutes per spot.
- Progress stays worked out from collects.

## API

**Fan (`ar/routers/hunts.ts`, renamed from `trails.ts`)**

| Procedure | Returns |
| --- | --- |
| `inArea`, `nearby`, `mine` | Name, cover, map picture, start, spots, route, distance, my progress |
| `get` | The same, plus clues, reward and what the paper map needs to draw progress |
| `start` | Opens the run |
| `claimReward` | As today |

- Collecting uses the existing `pins.collect`. There is no separate collect for hunts.
- `ArPin` gains nothing. AR matches pins to hunts by pin id, using the hunts it has loaded.
**Brand (`brand/routers/maps/hunt.ts`):** `list`, `get`, `save`, `submit`, `end`, `duplicate`,
`delete`, `stats`, `assist`, and admin `reviewQueue`, `approve`, `reject`. They call the hunt service
(`brand/server/hunts.ts`, renamed from `trails.ts`), which learns the new rules. `save` accepts a `mapImage` only from our own
bucket, and enforces the lock on live hunts. Collects show in the hunt's own stats.

## Code layout

| Part | Where |
| --- | --- |
| Hunt rules and limits | `packages/schemas/src/hunt.ts` (renamed from `trail.ts`) |
| Jigsaw cut: `cutPuzzle(n)` to outlines | `packages/ar-core/src/ar/puzzle.ts` |
| Paper layout: real points to paper positions, picture hash | `packages/geo/src/hunt-paper.ts` |
| Map maker, paper drawing | `apps/brand/src/features/hunts/` |
| Hunt list, page, paper map with progress | `apps/ar/src/app/(shell)/hunts/`, `src/components/hunts/` |
| Dashed route on the normal map | `apps/ar/src/components/hunts/NearbyHuntLines.tsx` (renamed) |
| 3D piece | `apps/ar/src/lib/ar/webgl/PuzzlePieceObject3D.ts` |

- The first three are pure functions shared by brand, fan app and server, so they can't disagree.
- `PuzzlePieceObject3D` offers the same methods as `ArPinObject3D`, so `ArSceneWebGL` places either.
  `ArSceneWebGL` is already about 700 lines: the hunt overlay is its own component, not more code in it.
- **The cut:** rows holding equal or nearly equal numbers of pieces, picked so pieces are as square as
  possible (7 = 3 + 4). Each shared edge is made once and used by both neighbours, so pieces always
  meet. The demo's check found no gaps or overlaps for 2 to 25; that check becomes a unit test.
- Artwork (paper, compass, drawings) is drawn by our code. The reference pictures are not used.
- Platform look and wording come from `@wadzzo/platform/branding`. Works on every platform.

## When things go wrong

| Situation | What happens |
| --- | --- |
| GPS is poor | As for any pin today |
| Connection drops during collect | The piece flies only after the server confirms; otherwise a retry message |
| An admin takes a hunt down, or it ends | Fans who started see "This hunt has ended" and keep their pieces |
| The reward runs out | The hunt can still be finished; the page says the reward is gone |
| Map upload fails | Nothing is saved as created; the draft is kept and can be retried |
| Hunt area crosses into another town | Allowed. The maker warns when it is over 5 km on foot |

## Known limits

- **Location can be faked.** Coordinates come from the phone, as for every pin today. Printed
  QR codes don't prevent it either, because a public pin's id is its code. Brands should not offer
  expensive prizes, and the Reward step says so.
- **The mobile app shows coins at first.** Because spots are public pins, today's mobile app shows them
  as normal coins, in order, and they count. The route, paper map and puzzle come in phase 2.

## Testing

- Unit: the cut (2 to 25), paper layout, hunt rules, order, picture hash.
- API: a draft or in-review hunt shows in no public list; collecting out of range, out of order or
  twice is refused; ending a hunt takes its spots off the map; a live hunt's lock holds; the mobile
  `/trails` answers keep their shape; pins behave as before.
- In a browser: make, review, start, collect, finish, claim.
- **Outdoors, on a real iPhone and Android phone:** one 5-spot hunt. The first version isn't
  done until this has been walked.

## Order of work

1. Rename trail to hunt, changing no behaviour. All existing tests still pass.
2. Data and shared rules, the cut and the paper layout, with tests.
3. Fix the public lists in the table above. Useful by itself.
4. Brand and admin API.
5. Map maker, then review page.
6. Fan API, spots and route on the normal map, hunt list and page.
7. AR view: puzzle piece, clue, corner puzzle, finish.
8. Outdoor test, then release.
9. Phase 2: the hunt look in the mobile app, using the new `/hunts` addresses.

The SQL runs on production before the code that needs it is deployed.

## Decided by me, for the owner to check

- Every spot is required and collected in order, though all are visible.
- A live hunt is locked, except clues, description and a later end date.
- Hints, the cold / warm / hot meter and "Show me the spot" are gone: with public spots they do nothing.
- Spots collect at the same distance as normal pins.
- Collecting the first spot joins the hunt, even without pressing Start.
- Spots are always new. Existing pins can't be used.
- Only a finishing reward in the first version.
- Old mobile API addresses keep working for installed apps, beside new `/hunts` ones.
- Old trails are ended, not turned into hunts.
