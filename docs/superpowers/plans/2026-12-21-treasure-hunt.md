# Treasure Hunt Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the hidden trail feature into public treasure hunts: a paper map the brand makes once, and an AR puzzle fans fill in spot by spot.

**Architecture:** Trail code is renamed to hunt, the database included (two SQL steps, so the running site keeps working). Pure shared code holds the rules, the jigsaw cut and the paper layout. A new full-screen maker replaces the old builder, and the fan screens and AR view build on the existing ones.

**Tech Stack:** Next 16, React 19, tRPC 11, Prisma 7, Zod, react-map-gl / mapbox-gl, three.js, Vitest, Tailwind 4, zustand.

**Spec:** `docs/superpowers/specs/2026-12-21-treasure-hunt-design.md`

## Global Constraints

- Database tables are renamed in two steps: before the deploy (old names keep working), then a cleanup after it.
- `/api/mobile/v1/trails…` keeps its addresses and answer shape; new `/hunts…` addresses sit beside it.
- No Mapbox image, street or route is saved. Lines are the brand's own curves.
- 2 to 25 spots; suggest 5 to 9. Name at most 22 characters. Clue at most 280 characters.
- Every spot required and collected in order. Auto-collect off. Normal collect distance.
- Live hunts are locked except clues, description and a later end date.
- Paper picture 1062 × 1800, JPEG, under 500 KB, through the existing S3 upload.
- No `prisma format`, no `prisma db push`, no Claude attribution.
- Nothing is committed, pushed, deployed or run against a shared database without the owner asking.
- People read "Hunt" and "Spot", never "Trail" or "Stop".

## Review Focus

- Two spots placed at the same point, or a hunt only a few metres wide: the paper map must still draw (no divide by zero). Task 2.
- A hunt whose saved picture is older than its spots: it must not reach review. Tasks 3 and 4.
- Old trail rows with no paper map: fans must never get them, and nothing may crash on them. Task 4.
- A fan who collected a spot before pressing Start: their progress must count. Task 4.
- A cover image that fails to load in AR: the piece must still show, in a plain colour. Task 7.

---

### Task 1: Rename trail to hunt

**Files:** every `*trail*` file under `apps/{ar,brand,express-wadzzo}` and `packages/{api,db,geo,schemas,agent-contract,ai}`; `docs/trails` → `docs/hunts`.

**Interfaces — Produces:** `Hunt`, `HuntStop`, `HuntRun` models; `LocationGroup.huntOwnerId`, `huntStops`; `@wadzzo/schemas/hunt` (`saveHuntSchema`, `huntProgress`, `orderLockReason`, `MIN_HUNT_STOPS`, `MAX_HUNT_STOPS`); `@wadzzo/geo/hunt-geometry`; `hunts(db)`; `api.hunts.*`, `api.maps.hunt.*`; `huntApprovalGate`, `assertHuntOrder`, `recordHuntCollect`.

- [ ] Record the test and typecheck results before starting.
- [ ] Rename files with `git mv`, then names in code. Leave `trailing`, `/trails` mobile paths and existing SQL files alone.
- [ ] Write both SQL steps and prove on a scratch database that old names still work after step 1 and nothing is left after step 2.
- [ ] Old pages `/trails`, `/pins/trails`, `/admin/trails` redirect to the hunt pages.
- [ ] Remove the old builder: map-view's trail mode, `builder-store`, `stop-dialogs`, `trail-builder`, `trail-build-layers`, `trail-track`, `routing.ts`, the agent's trail tools and actions. Old agent chats with a trail proposal must still open.
- [ ] Typecheck and tests match the starting results. Save the rename as its own patch in the scratchpad.

### Task 2: Jigsaw cut and paper layout

**Files:** Create `packages/geo/src/puzzle.ts`, `packages/geo/src/hunt-paper.ts`; tests beside each.

**Interfaces — Produces:**
- `cutPuzzle(n: number): { width: 400; height: 300; rows: number[]; pieces: PuzzlePiece[] }`, `PuzzlePiece = { index; outline: [number, number][]; box: {x,y,w,h}; centre: [number, number] }`
- `type HuntMap = { v: 1; start: LngLat; bends: LngLat[]; drawings: { kind: DrawingKind; at: LngLat }[]; pictureOf: string | null }`
- `huntSections(start, spots, bends): HuntSection[]`, `paperLayout(input): { start; spots; lines; drawings }` in 0–1 picture coordinates, `pictureKey(input): string`

- [ ] Tests: pieces for every n from 2 to 25 number n and their areas sum to 400 × 300 within 0.1%; rows for 7 are `[3, 4]`; a piece's shared edge equals its neighbour's reversed.
- [ ] Tests: everything lands inside the paper; east is right and north is up; equal ground distances give equal paper distances; identical points give finite numbers; `pictureKey` changes with a moved spot, bend, drawing, order or name and with nothing else.
- [ ] Implement until they pass.

### Task 3: Hunt rules and data

**Files:** `packages/schemas/src/hunt.ts`, `packages/db/prisma/schema.prisma`, create `packages/db/prisma/sql/2026-12-21-treasure-hunts.sql`, tests.

**Interfaces — Produces:** `Hunt.huntMap Json?`, `Hunt.mapImage String?`; `huntMapSchema`; `saveHuntSchema` (title ≤ 22, `map`, `mapImage`, `stops[].clue`); `submitProblems(hunt): string[]`; `liveChangeProblem(before, input): string | null`.

- [ ] Tests: 1 and 26 spots refused, 2 and 25 accepted; missing cover, clue, picture, stale picture and past end date each give their own message; a live hunt accepts a new clue, description and later end date and refuses a moved, added or reordered spot, a new name, cover or earlier end date.
- [ ] Implement, write the SQL, generate, validate.

### Task 4: Server

**Files:** `packages/api/src/brand/server/hunts.ts`, `brand/routers/maps/hunt.ts`, `ar/routers/hunts.ts`, `ar/server/hunts.ts`, `ar/mobile/routes.ts`, and the four public lists in the spec's table.

**Interfaces — Produces:** `maps.hunt.{list,get,save,submit,end,duplicate,delete,stats,assist,reviewQueue,approve,reject}`; `hunts.{nearby,inArea,get,mine,start,claimReward}` with `map` and `mapImage`; mobile `/trails` answers unchanged through `toMobileTrail`.

- [ ] Tests: `fanVisible` needs a `mapImage`; `toMobileTrail` returns exactly the old keys; `save` refuses a `mapImage` outside our bucket and recomputes `pictureOf`.
- [ ] Ending a hunt hides its spots. Duplicate copies everything as a draft with new spots.
- [ ] Gate the widget, creator page and old game list; refuse hunt spots and hidden pins in the old game collect.

### Task 5: Brand map maker and review

**Files:** Create `apps/brand/src/features/hunts/{hunts-page,hunt-maker,maker-store,maker-map,paper-canvas,puzzle-preview}.tsx?`, `app/(portal)/pins/hunts/{page,new/page,[id]/page}.tsx`, `features/admin/hunts-page.tsx`; modify `components/shell/nav.ts`.

**Interfaces — Produces:** `drawPaper(canvas, input)`, `paperJpeg(input): Promise<File>`, `useHuntMaker` store.

- [ ] Tests for the store: add, move, bend, reorder, delete, undo; deleting a spot straightens the joined line.
- [ ] Build the maker, list and review page. Check in a browser at desktop and phone width.

### Task 6: Fan map, list and hunt page

**Files:** `apps/ar/src/app/(shell)/hunts/**`, `components/hunts/{NearbyHuntLines,HuntCard,PaperMap,PuzzleBoard}.tsx`, `(shell)/map/page.tsx`.

- [ ] Draw every live hunt's dashed route and start flag on the map, with spot numbers.
- [ ] Hunt page: paper map with progress on top, puzzle, spots, reward, Start and Directions.

### Task 7: AR

**Files:** Create `apps/ar/src/lib/ar/webgl/PuzzlePieceObject3D.ts`, `components/ar/HuntOverlay.tsx`; modify `ArSceneWebGL.tsx`, `(shell)/ar/page.tsx`.

**Interfaces — Consumes:** `cutPuzzle`, `api.hunts.inArea`. **Produces:** `PuzzlePieceObject3D` with the methods of `ArPinObject3D`; `activeHunt(hunts, fix, followId)`.

- [ ] Tests for `activeHunt`: joined and unfinished only, inside its area, last opened wins.
- [ ] Piece with cover slice and badge; clue at the top; corner puzzle; fly and snap after the server confirms; finish screen with reward.

### Task 8: Check the whole thing

- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` for ar and brand.
- [ ] On the local Docker database only: make, review, start, collect, finish and claim one hunt in a browser.
- [ ] Update `docs/hunts/README.md` to what was built.
- [ ] Left for the owner: the outdoor walk on real phones, ending old trails in production, running the SQL in production.
