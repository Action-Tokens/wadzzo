# Layers Own Their Map Designs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn "maps contain layers" into "a layer may have its own map design": turning a layer on loads its design, in the brand portal, the fan web app and mobile.

**Architecture:** `CustomMap` gets an optional owner layer (`layerId`, unique). A map with no layer that is its owner's live map is the **base look**. Each map screen keeps the order in which layers were turned on: the base style comes from the last designed layer that's on (else the base look, else today's Wadzzo 3D), and the drawn parts (`wz-draw-*`) of every other designed layer that's on are added to the map at runtime by one shared helper in `@wadzzo/map-style`. The old layer↔map links and map switchers go; old mobile builds keep working through unchanged response shapes.

**Tech Stack:** Prisma 7 + hand-written SQL migrations, tRPC, zod, Next 16 (brand, ar), mapbox-gl / react-map-gl, Expo + `@rnmapbox/maps` 10.3.5 (its `Style` component), vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md`

## Global Constraints

- One design per layer, optional (L1). No map switcher, no "Show on maps", no "Publish first" on layers anywhere.
- Look = last designed layer turned on; drawings = every designed layer on; pins = every layer on; off → previous designed layer still on → base look → Wadzzo 3D (L2).
- Brand portal on open: the picked layer is on. Fan map on open: regular drops only. The order isn't saved (L9).
- The App Store mobile build must keep working: `GET /api/mobile/v1/maps` keeps its shape (base look only), layer chips keep `allMaps` (always `true`), `map=` is accepted and ignored.
- Only published designs change what a viewer sees; a draft design changes nothing.
- Migrations: additive SQL first (before the code deploys), cleanup SQL only after every app is on the new code. Style of `packages/db/prisma/sql/2026-12-05-layer-on-default.sql`.
- Copy is short and plain. The panel and sheets are titled **Layers**.
- No Claude co-author or attribution lines in commits (user's rule).

## Review Focus

1. **Base style swap while other layers are on**: mapbox drops runtime sources and layers on `setStyle`, so the stacked drawings must come back after the new style loads. Test in Task 1 (`syncDrawings` re-adds after a style reset).
2. **A design's style can't be fetched** (unpublished meanwhile, 404, offline): that layer's look and drawings are skipped and the map keeps working. Tests in Task 5 and Task 7.
3. **Light/dark theme change with designed layers on**: base and drawings switch to the new theme's style. Test in Task 5.
4. **The layer giving the look is deleted or loses its design while on**: it drops out of the order and the look falls back. Test in Task 1 (`lookLayerId` ignores ids not in `designed`).
5. **Old App Store build**: `/maps` returns `{ maps: [base] | [], defaultId }`, `/layers` chips have `allMaps: true`, `/pins?map=x` returns the same pins as no `map`. Tests in Task 4.

---

### Task 1: Stacking helpers in `@wadzzo/map-style`

**Files:**
- Create: `packages/map-style/src/layer-designs.ts`
- Modify: `packages/map-style/src/index.ts` (export it)
- Test: `packages/map-style/src/__tests__/layer-designs.test.ts`

**Interfaces:**
- Produces:
  - `lookLayerId(onOrder: readonly string[], designed: ReadonlySet<string>): string | null`: the last id in `onOrder` that is in `designed`.
  - `type Drawings = { ns: string; sources: Record<string, SourceSpecification>; layers: LayerSpecification[] }`
  - `drawingsOf(style: StyleSpecification, ns: string): Drawings`: the sources and style layers whose id starts with `wz-draw-` (use `isDrawStyleLayer` / `drawSourceId` from `build.ts`), re-id'd as `wz-draw-${ns}-${rest}` (sources too, and each layer's `source` updated), so they still match `isDrawStyleLayer` and two designs can't clash.
  - `type MapLike = { getSource(id: string): unknown; addSource(id: string, s: SourceSpecification): void; removeSource(id: string): void; getLayer(id: string): unknown; addLayer(l: LayerSpecification): void; removeLayer(id: string): void; getStyle(): { layers?: { id: string }[] } }`
  - `syncDrawings(map: MapLike, wanted: readonly Drawings[]): void`: makes the map's `wz-draw-<ns>-*` runtime parts exactly `wanted` (adds missing, removes those whose `ns` isn't wanted; leaves the base style's own `wz-draw-*` without an `ns` alone). Idempotent.

- [ ] **Step 1: Write the failing tests**

```ts
describe("lookLayerId", () => {
  it("is the last designed layer turned on", () =>
    expect(lookLayerId(["a", "b", "c"], new Set(["a", "b"]))).toBe("b"));
  it("is null when no designed layer is on", () =>
    expect(lookLayerId(["c"], new Set(["a"]))).toBeNull());
  it("ignores a layer that lost its design", () =>
    expect(lookLayerId(["a", "b"], new Set(["a"]))).toBe("a"));
});
describe("drawingsOf", () => {
  // style with source "wz-draw-x1", layers "wz-draw-x1-fill" (source wz-draw-x1) and "water"
  it("keeps only drawn parts, namespaced", () => {
    const d = drawingsOf(style, "L1");
    expect(Object.keys(d.sources)).toEqual(["wz-draw-L1-x1"]);
    expect(d.layers.map((l) => [l.id, (l as { source: string }).source])).toEqual([
      ["wz-draw-L1-x1-fill", "wz-draw-L1-x1"],
    ]);
  });
});
describe("syncDrawings", () => {
  it("adds wanted drawings and removes unwanted ones", ...);          // fake MapLike records calls
  it("does nothing the second time (idempotent)", ...);
  it("re-adds everything after the style was replaced", ...);          // fake map emptied, call again → all added
  it("leaves the base style's own wz-draw layers alone", ...);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm -C packages/map-style exec vitest run src/__tests__/layer-designs.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `layer-designs.ts`** as specified above; export from `index.ts`.

- [ ] **Step 4: Run the tests**

Run: `pnpm -C packages/map-style exec vitest run src/__tests__/layer-designs.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/map-style/src/layer-designs.ts packages/map-style/src/index.ts packages/map-style/src/__tests__/layer-designs.test.ts
git commit -m "feat(map-style): stack layer designs' drawings on a map"
```

---

### Task 2: Database: a design's owner layer

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (`CustomMap`, `PinLayer`)
- Create: `packages/db/prisma/sql/2026-12-07-layer-designs.sql`

**Interfaces:**
- Produces: `CustomMap.layerId String? @unique` with `layer PinLayer? @relation(fields: [layerId], references: [id], onDelete: Cascade)`; `PinLayer.design CustomMap?`. `PinLayerMap`, `PinLayer.onDefault`, `MapEmbed.mapId` stay for now (Task 9).

- [ ] **Step 1: Edit the schema** as above, with a `///` comment: "The layer this design belongs to (docs/layers, layer designs). Null = its owner's base look when `isLive`."

- [ ] **Step 2: Write the SQL** (header comment in the style of `2026-12-05-layer-on-default.sql`, safe to run twice):
  - `ALTER TABLE "CustomMap" ADD COLUMN IF NOT EXISTS "layerId" TEXT;`
  - unique index `CustomMap_layerId_key` on `"layerId"` (`CREATE UNIQUE INDEX IF NOT EXISTS`);
  - FK `CustomMap_layerId_fkey` → `"PinLayer"("id") ON DELETE CASCADE ON UPDATE CASCADE`, added only if missing (`DO $$ … IF NOT EXISTS (select from pg_constraint …)`);
  - `DELETE FROM "CustomMap" WHERE "layerId" IS NULL AND "isLive" = false;` (removes designs that are neither a layer's nor a base look; on production today that is exactly the 4 "Untitled map" rows the user approved deleting; versions cascade, embeds' `mapId` is set null).

- [ ] **Step 3: Generate and check the schema matches the SQL**

Run: `pnpm -C packages/db generate` then `pnpm -C packages/db exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` against the **local dev DB** (memory: ep-icy-shadow) after applying the SQL there with `psql`.
Expected: the diff lists no `CustomMap` changes (the known `Album`/`Song`/`User_Song` drops are expected and must not be applied).

- [ ] **Step 4: Commit**

```bash
git add packages/db/prisma/schema.prisma packages/db/prisma/sql/2026-12-07-layer-designs.sql
git commit -m "feat(db): a map design can belong to a layer"
```

---

### Task 3: Brand API: designs for layers and the base look

**Files:**
- Modify: `packages/schemas/src/custom-map.ts` (`createMapSchema`), `packages/schemas/src/layer.ts` (drop `mapIds` from create/update)
- Modify: `packages/api/src/brand/server/custom-maps.ts` (`create`, `get`, `MAP_SUMMARY_SELECT`)
- Modify: `packages/api/src/brand/routers/maps/custom-map.ts` (`create`, `get`)
- Modify: `packages/api/src/brand/routers/maps/layer.ts` (`list` returns `design`; `create`/`update` stop touching links)
- Test: `packages/api/src/brand/__tests__/custom-maps.test.ts`, `packages/api/src/__tests__/layers.test.ts`

**Interfaces:**
- Consumes: Task 2 columns.
- Produces:
  - `createMapSchema` gains `for: z.union([z.object({ layerId: z.string().min(1) }), z.object({ base: z.literal(true) })])`, **optional until Task 9** so today's New map page still compiles; Task 9 makes it required. `owner` stays (`"platform"` + `{ base: true }` = the platform base look).
  - `customMaps(db).create(owner, { name, description, doc, userId, layerId?: string, base?: boolean })`: with `layerId`, the layer must have `creatorId === owner.creatorId` and no design yet (else `VALIDATION_FAILED` "This layer already has a map design"); with `base`, the row is created `isLive: true`, refused if the owner already has a live map ("You already have a base look").
  - `maps.custom.get` adds `layer: { id: string; name: string } | null` and `isBase: boolean`.
  - `type LayerDesign = { id: string; published: boolean; version: number; has3d: boolean; thumbnailUrl: string | null }`; `maps.layer.list` items add `design: LayerDesign | null` (keep returning `mapIds` until Task 9). New `maps.layer.base` query: the acting brand's base look `LayerDesign | null`.
  - `maps.layer.delete`'s answer adds `deletedDesign: boolean` so the dialog can say so.

- [ ] **Step 1: Write failing tests**
  - `custom-maps.test.ts`: "creates a design for the brand's own layer"; "refuses a second design for the same layer"; "refuses another brand's layer"; "creates the base look as the live map"; "refuses a second base look"; "`get` names the layer, or says it's the base look".
  - `layers.test.ts`: "lists each layer's design (null when none, published flag when drafted)"; "ignores `mapIds` sent by an old client".

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm -C packages/api exec vitest run src/brand/__tests__/custom-maps.test.ts src/__tests__/layers.test.ts`
Expected: FAIL on the new cases.

- [ ] **Step 3: Implement** as in Interfaces. `has3d` from `templateSupports3d(template)` as `ar/routers/maps.ts` does; `published` = `publishedBy !== null` (as `summaries` does).

- [ ] **Step 4: Run the tests**

Run: same command. Expected: PASS. Then `pnpm -C packages/api exec tsc --noEmit`: no errors.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(api): map designs for layers and the base look"
```

---

### Task 4: Fan API and mobile compatibility

**Files:**
- Modify: `packages/api/src/shared/layers.ts` (`mapLayerChips`: add `design`, `allMaps: true`)
- Modify: `packages/api/src/ar/routers/pins.ts` (`list`, `layers`: stop applying `layerMapWhere`; keep accepting `map`)
- Modify: `packages/api/src/ar/routers/trails.ts` (same: stop applying `layerMapWhere`)
- Modify: `packages/api/src/ar/routers/maps.ts` (`viewerMaps` → base look only; new `base` query; `embedMap` ignores `mapId`)
- Modify: `packages/api/src/ar/mobile/routes.ts` (`/maps` unchanged path, now base only)
- Test: `packages/api/src/__tests__/layers.test.ts`, `packages/api/src/__tests__/embed-map.test.ts`, new `packages/api/src/__tests__/mobile-maps-compat.test.ts`

**Interfaces:**
- Consumes: `LayerDesign` shape from Task 3 (define it once in `packages/api/src/shared/layers.ts` and import it in Task 3's router).
- Produces:
  - `MapLayerChip` adds `design: { id: string; version: number; has3d: boolean } | null` (published designs only); `allMaps` is always `true`.
  - `maps.base` (public): `{ id: string; version: number; has3d: boolean } | null`: the platform's base look; with `creatorId`, that brand's base look, else the platform's.
  - `viewerMaps(db, platform, creatorId?)` returns `{ maps: ViewerMap[], defaultId }` with at most one map: the base look `maps.base` would pick, `isLive: true`, `defaultId` its id (or `{ maps: [], defaultId: null }`).
  - `embedMap(db, { creatorId })`: brand base look, else platform base look, else null.

- [ ] **Step 1: Write failing tests**
  - `mapLayerChips`: "a chip carries its layer's published design, and null for a draft"; "every chip says allMaps".
  - `mobile-maps-compat.test.ts`: "`/maps` returns only the base look, as the live default"; "`/maps` is empty with no base look"; "`/pins?map=x` returns the same pins as no map"; "`/layers?map=x` returns the same chips as no map".
  - `embed-map.test.ts`: replace the picked-map cases with "shows the brand's base look, else the platform's, else Default".

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm -C packages/api exec vitest run src/__tests__/layers.test.ts src/__tests__/embed-map.test.ts src/__tests__/mobile-maps-compat.test.ts`
Expected: FAIL on the new cases.

- [ ] **Step 3: Implement** as in Interfaces. Delete the `layerMapWhere` cases from `layers.test.ts` (the function goes in Task 9).

- [ ] **Step 4: Run the tests and the type check**

Run: same command, then `pnpm -C packages/api exec tsc --noEmit`. Expected: PASS, no errors.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(api): fans get layer designs; old mobile builds see the base look"
```

---

### Task 5: Brand portal: the Layers panel and the map

**Files:**
- Modify (rewrite): `apps/brand/src/features/maps/maps-layers-panel.tsx`
- Replace: `apps/brand/src/features/maps/active-map.ts` → `apps/brand/src/features/maps/layers-on.ts`
- Create: `apps/brand/src/components/map-kit/use-layer-designs.ts`
- Modify: `apps/brand/src/components/map-kit/base-map.tsx`, `apps/brand/src/features/pins/map-view.tsx`
- Test: `apps/brand/src/features/maps/__tests__/layers-on.test.ts`, `apps/brand/src/components/map-kit/__tests__/use-layer-designs.test.ts`

**Interfaces:**
- Consumes: `lookLayerId`, `drawingsOf`, `syncDrawings` (Task 1); `maps.layer.list` `design`, `maps.layer.base` (Task 3); `useSelectedLayer`, `REGULAR` (`features/pins/layers/selected-layer.ts`).
- Produces:
  - `useLayersOn` (zustand, in memory): `{ order: string[]; turnOn(id): void; turnOff(id): void; reset(ids: string[]): void }`. `turnOn` moves the id to the end. `REGULAR` is a valid id (regular pins' eye).
  - `useLayerDesigns({ order, designs, base, theme }): { look: { id: string; version: number; has3d: boolean } | null; overlays: { ns: string; id: string; version: number }[] }`: `look` = design of `lookLayerId(order, published ids)`, else `base`; `overlays` = every other on layer with a published design.
  - `BaseMap` prop `customMap` keeps its meaning (the look); new prop `overlays?: { ns: string; id: string; version: number }[]`. BaseMap fetches each overlay's `mapStylePath(id, theme, version)`, runs `drawingsOf(style, ns)`, and calls `syncDrawings` on load, on `style.load`, and when `overlays` or theme change. A failed fetch skips that overlay.

- [ ] **Step 1: Write failing tests**
  - `layers-on.test.ts`: "turning on moves a layer to the end"; "turning off removes it"; "reset puts the picked layer on".
  - `use-layer-designs.test.ts`: "look is the last designed layer on"; "falls back to the base look, then null"; "a draft design gives no look"; "overlays are the other designed layers on"; "theme change refetches overlay styles"; "a failed overlay fetch is skipped".

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm -C apps/brand exec vitest run src/features/maps/__tests__/layers-on.test.ts src/components/map-kit/__tests__/use-layer-designs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the store, hook and BaseMap props.**

- [ ] **Step 4: Rewrite the panel** to the spec's "Brand portal" sketch: one list (layers by name, then **Regular pins**), each row: eye (`turnOn/turnOff`), pick (row click → `useSelectedLayer` + `turnOn`), design state (**+ Design** / **Design** / **Draft**; Regular pins: **Base look**), edit pencil. Footer: **+ New layer** only. Header: title "Layers", 2D/3D, fold. Toolbar button text: picked layer name, plus "+N" for the others on. **+ Design** calls `maps.custom.create({ owner, template: "wadzzo-3d", name: <layer name>, for: { layerId } })` (Regular pins: `for: { base: true }`) and routes to `/pins/editor/<id>`. Remove the map cards, "All maps" tags, "Publish first" box and New map button. `map-view.tsx` passes `customMap={look}` and `overlays` from `useLayerDesigns`, and shows pins of every id in `order`.

- [ ] **Step 5: Run the tests, type check and look at it**

Run: the Step 2 command, then `pnpm -C apps/brand exec tsc --noEmit`. Expected: PASS, no errors. Then `pnpm dev:brand`, open Pins › Map, make two layers with published designs, check: turning B on shows B's look with A's drawings; turning B off goes back to A's look; switching to dark keeps both.

- [ ] **Step 6: Commit**

```bash
git commit -am "feat(brand): Layers panel; a layer's design loads when it's on"
```

---

### Task 6: Brand portal: dialog, editor, embeds, platform base look

**Files:**
- Modify: `apps/brand/src/features/pins/layers/layer-dialog.tsx` (remove Show on maps; add Map design line)
- Modify: `apps/brand/src/features/map-editor/top-bar.tsx`, `publish-dialog.tsx` (no live switch; "Design for layer <name>" / "Base look"; back → `/pins`)
- Modify: `apps/brand/src/app/**/pins/editor/page.tsx` (redirect to `/pins`); delete `apps/brand/src/features/maps/maps-page.tsx`
- Modify: `apps/brand/src/features/embeds/embed-editor-page.tsx` (remove the Map picker)
- Modify: `apps/brand/src/features/admin/platforms-page.tsx` ("Design base look" per platform)
- Test: `apps/brand/src/features/pins/layers/__tests__/layer-dialog.test.tsx`

**Interfaces:**
- Consumes: `maps.custom.create` `for` (Task 3), `maps.custom.get` `layer`/`isBase` (Task 3), `maps.layer.delete` `deletedDesign` (Task 3).
- Produces: nothing new for later tasks.

- [ ] **Step 1: Write failing tests**: "the dialog has no Show on maps"; "a layer without a design offers Add a design"; "a layer with one offers Edit design and Remove design"; "delete warns that the design goes too".

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm -C apps/brand exec vitest run src/features/pins/layers/__tests__/layer-dialog.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the dialog**; **Remove design** calls `maps.custom.delete`. Then the editor top bar, publish dialog, redirect, embed editor and platforms page as listed. The platforms page button creates `{ owner: "platform", platformId, for: { base: true } }` or opens the existing base look.

- [ ] **Step 4: Run the tests and type check**

Run: the Step 2 command, then `pnpm -C apps/brand exec tsc --noEmit` and `pnpm -C apps/brand test`. Expected: PASS, no errors.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(brand): layer dialog designs, editor names its layer, no map pickers"
```

---

### Task 7: Fan web (`apps/ar`)

**Files:**
- Modify: `apps/ar/src/components/map/LayerSheet.tsx` (remove the Maps cards; map icon on designed layers; title "Layers")
- Modify: `apps/ar/src/lib/ar/layers.ts` (`useMapLayer`: turning a layer on appends it to `view.layers`, so the array is the on order)
- Delete: `apps/ar/src/lib/ar/active-map.ts`; Create: `apps/ar/src/lib/ar/layer-designs.ts`
- Modify: `apps/ar/src/components/map/MapCanvas.tsx`, embed page under `apps/ar/src/app/(bare)/embed/[id]/`
- Test: `apps/ar/src/lib/ar/layers.test.ts`, new `apps/ar/src/lib/ar/layer-designs.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers; `pins.layers` chip `design`, `maps.base` (Task 4).
- Produces: `useFanLayerDesigns(view: LayerView, layers: ArMapLayer[], theme)`: same result shape as Task 5's `useLayerDesigns` (`look`, `overlays`), with `base` from `maps.base`.

- [ ] **Step 1: Write failing tests**: "turning a layer on appends it; on again keeps one copy at the end"; "look comes from the last designed layer on, else the platform base look"; "a failed overlay fetch is skipped".

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm -C apps/ar exec vitest run src/lib/ar/layers.test.ts src/lib/ar/layer-designs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**; `MapCanvas` takes its style from `look` (replacing `useActiveMap`) and syncs overlays with `syncDrawings` exactly as Task 5's BaseMap; stop sending `map` with `pins.list`/`pins.layers`. The embed page uses `embedMap(db, { creatorId })`.

- [ ] **Step 4: Run the tests, type check, look at it**

Run: the Step 2 command, `pnpm -C apps/ar exec tsc --noEmit`, `pnpm -C apps/ar test`. Expected: PASS. Open the fan map: no map cards; turning on a designed layer changes the look; AR camera still shows the same pins.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(ar): fans turn layers on and their designs load"
```

---

### Task 8: Mobile

**Files:**
- Modify: `apps/mobile/src/components/map/LayerSheet.tsx` (remove Maps cards; map icon on designed layers)
- Modify: `apps/mobile/src/lib/ar/layers.ts` (on order, as Task 7)
- Replace: `apps/mobile/src/lib/ar/activeMap.ts` → `apps/mobile/src/lib/ar/layerDesigns.ts`
- Modify: `apps/mobile/src/components/map/MapCanvas.tsx`, `apps/mobile/src/components/brand/BrandMap.tsx`, `apps/mobile/src/lib/api/queries.ts`

**Interfaces:**
- Consumes: Task 1 `lookLayerId`, `drawingsOf`; `/layers` chip `design`; new `GET /api/mobile/v1/maps/base` (add it in `packages/api/src/ar/mobile/routes.ts` → `caller.maps.base({ creatorId? })`, as part of this task).
- Produces: `useMobileLayerDesigns(...)`: same `look` / `overlays` shape as Task 7.

- [ ] **Step 1: Implement.** `MapCanvas` sets `styleURL` from `look` (falling back to today's style on load error, as now). Overlays render as `<Mapbox.Style json={{ version: 8, sources, layers }} />` per overlay, built from `drawingsOf(fetchedStyle, ns)`; no style reload on toggle. Remove the saved active map. `BrandMap` uses `maps/base?creatorId=`.

- [ ] **Step 2: Type check**

Run: `pnpm -C apps/mobile exec tsc --noEmit`. Expected: no errors.

- [ ] **Step 3: Check on a device or simulator** (`pnpm -C apps/mobile start`): turning on a designed layer changes the look; a second one adds its drawings; turning both off returns to the base look; an older server (no `design` on chips) behaves as today.

- [ ] **Step 4: Commit**

```bash
git commit -am "feat(mobile): layers carry their map designs"
```

---

### Task 9: Cleanup and docs

**Files:**
- Delete code: `layerMapWhere` (`packages/api/src/shared/layers.ts`), `layerVisibleOnMap` (`packages/map-style/src/visibility.ts`; keep `DEFAULT_MAP` and `mapStylePath` if still used), `checkLayerMaps` (`packages/api/src/brand/lib/custom-map-access.ts`), `layerMapIds`/`layerMapIdsSchema`, `maps.custom.list`/`available`/`setLive`/`clearLive`, `mapIds` in `maps.layer.list`, `useLayersFollowMap`.
- Modify: `packages/db/prisma/schema.prisma` (drop `PinLayerMap`, `PinLayer.onDefault`, `MapEmbed.mapId`)
- Create: `packages/db/prisma/sql/2026-12-07-drop-layer-map-links.sql` (header: "run only after brand, ar and the API are deployed with layer designs")
- Modify: `docs/layers/README.md` (rules, Brand portal, replace "Show on maps" with "Layer designs", Data table, mobile compat), `docs/map-editor/README.md` (mark D6, D7, P1–P3 and §7 superseded by the spec; Progress log line)

- [ ] **Step 1: Remove the code and schema fields** listed above, and make `createMapSchema.for` required (Task 3).

- [ ] **Step 2: Run everything**

Run: `pnpm -C packages/db generate && pnpm turbo run test` and `pnpm turbo run typecheck` (or each package's `tsc --noEmit` if there is no typecheck task). Expected: all pass; `grep -rn "PinLayerMap\|onDefault\|layerMapWhere\|layerVisibleOnMap" apps packages --include='*.ts' --include='*.tsx' -l | grep -v node_modules` prints nothing.

- [ ] **Step 3: Update the docs.**

- [ ] **Step 4: Commit**

```bash
git commit -am "chore: remove layer-to-map links; docs for layer designs"
```

## Deploy order

1. Apply `2026-12-07-layer-designs.sql` to production (deletes the 4 approved test maps).
2. Deploy the API, brand and ar (Tasks 1–7).
3. Ship the mobile build (Task 8). Old builds keep working against step 2.
4. Deploy Task 9, then apply `2026-12-07-drop-layer-map-links.sql` (the code before Task 9 still reads what it drops).
