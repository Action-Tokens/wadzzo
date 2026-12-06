# Mobile Maps & Layers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mobile fans can switch to published custom maps and see "Layers on <map>" in a sheet laid out like the web's.

**Architecture:** One additive REST route (`GET /api/mobile/v1/maps` → `caller.maps.list`). The app keeps the picked map in a persisted zustand store, resolves it against `/maps` the way the web does, loads the custom style by URL, and sends `map=` with pins and layers requests. The sheet is rewritten after `apps/ar/src/components/map/LayerSheet.tsx`.

**Tech Stack:** Expo 57 / React Native 0.86, `@rnmapbox/maps` 10.3 (`snapshotManager`), TanStack Query 5, zustand 5 (`persistStorage`), NativeWind classes; vitest in `packages/api`.

**Spec:** `docs/superpowers/specs/2026-12-06-mobile-maps-and-layers-design.md`

## Global Constraints

- Never change an existing `/api/mobile/v1` route; only add `/maps`. Old builds must behave as today.
- `apps/mobile` has no `@wadzzo/*` deps: copy types and `"/api/maps/<id>/style/<theme>?v=<version>"` into the app.
- Map id for Default is the string `"default"`.
- 2D/3D stays on the rail (`MapModeButton`); a map with `has3d: false` is always flat.
- Copy: header "Maps & layers", section "MAPS", list title "Layers on {name}", "Show all" / "Hide all", "Regular drops", "All maps", "{n} drop(s)".
- No Claude attribution in commits.

## Review Focus

- `/maps` fails or is slow (old server, offline): the sheet shows only Default and the map loads Default, never a blank map. → Task 2 `useActiveMap` returns `id: "default"` on error; Task 3 waits only while `loading`.
- A saved map was unpublished/unlisted: falls back to the platform's live map, else Default. → Task 2 `resolveViewerMap` cases.
- Switching map while layers are on: layers not on the new map are forgotten by the existing `keepOnly` once the new list loads, not before. → Task 3 keeps `loaded` false until the new key answers.
- Snapshot fails (bad style, no token, offline): card shows the gradient fallback, never an endless skeleton. → Task 4 resolves `null` on error/timeout (20 s).
- Theme flip light↔dark: style URL and pictures follow the theme. → Task 3/4 key on theme.

---

### Task 1: `GET /maps` mobile route

**Files:**
- Modify: `packages/api/src/ar/mobile/routes.ts` (after `/layers`)
- Test: `packages/api/src/__tests__/layers.test.ts` (in `describe("mobile /pins contract")`)
- Modify: `apps/mobile/docs/02-api.md` (document `/maps`)

**Interfaces:**
- Produces: `GET /maps` → `{ maps: ViewerMap[]; defaultId: string | null }` where `ViewerMap = { id, name, owner: { kind: "platform"|"brand", name: string|null, logo: string|null }, isLive, publishedVersion, has3d, thumbnailUrl }`.

- [ ] Step 1: test `it("has a /maps route that lists the fan's maps")`: handler with `caller: { maps: { list } }`, `list` resolves `{ maps: [], defaultId: null }`; expect `list` called with `undefined` and the result returned as-is.
- [ ] Step 2: `pnpm --filter @wadzzo/api test layers` → FAIL (no route).
- [ ] Step 3: add `{ method: "GET", path: "/maps", auth: "optional", handler: ({ caller }) => caller.maps.list() }`.
- [ ] Step 4: same command → PASS; full `pnpm --filter @wadzzo/api test` → all pass.
- [ ] Step 5: doc entry in `02-api.md`; commit `feat(api): mobile /maps lists the maps a fan can switch to`.

### Task 2: Active map on the device

**Files:**
- Create: `apps/mobile/src/lib/ar/activeMap.ts`

**Interfaces:**
- Produces: `DEFAULT_MAP = "default"`; `type ViewerMap` (as Task 1); `useActiveMapStore` (persist name `"wadzzo-active-map"`, `{ id: string | null; set(id: string): void }`); `resolveViewerMap(saved: string | null, data?: { maps: ViewerMap[]; defaultId: string | null }): ViewerMap | null` (same rule as `apps/ar/src/lib/ar/active-map.ts`); `useActiveMap(): { id: string; map: ViewerMap | null; maps: ViewerMap[]; loading: boolean }` (query key `["maps"]`, `staleTime` 5 min, error → `maps: []`, `loading` only while first load); `mapStyleUrl(map: ViewerMap, theme: "light" | "dark"): string` = `SERVER_URL + "/api/maps/" + encodeURIComponent(id) + "/style/" + theme + "?v=" + version`.

- [ ] Step 1: implement; `pnpm --filter wadzzo typecheck` → no errors.
- [ ] Step 2: commit with Task 3.

### Task 3: The map follows the active map

**Files:**
- Modify: `apps/mobile/src/lib/api/queries.ts` (`usePinsQuery`, `qk.pins`)
- Modify: `apps/mobile/src/lib/ar/layers.ts` (`useMapLayers`)
- Modify: `apps/mobile/src/components/map/MapCanvas.tsx` (`styleURL`)
- Modify: `apps/mobile/src/app/(tabs)/map.tsx` (3D lock, toast)

**Interfaces:**
- Consumes: `useActiveMap`, `mapStyleUrl` (Task 2).
- Produces: `usePinsQuery(area)` and `useMapLayers(area)` send `&map=<id>` (or `?map=` with no area) and include the id in their query keys; both `enabled` only when `!active.loading`. `useMapLayers` also returns `loaded: false` until its current key answers.

- [ ] Step 1: queries + layers: add `map` to URL and key. `pins.ts` (AR camera) needs no change: it goes through `usePinsQuery`.
- [ ] Step 2: MapCanvas: `styleURL = active.map ? mapStyleUrl(active.map, theme) : mapStyleFor(mode, theme)`; `is3d` = chosen 3D && (`active.map ? active.map.has3d : true`), used for pitch and `pitchEnabled`.
- [ ] Step 3: map.tsx: the rail toggle with a flat-only map shows toast "This map is 2D only" and doesn't flip.
- [ ] Step 4: `pnpm --filter wadzzo typecheck` and `pnpm --filter wadzzo lint` → clean on changed files.
- [ ] Step 5: commit `feat(mobile): the map shows the custom map a fan picked`.

### Task 4: Map pictures

**Files:**
- Create: `apps/mobile/src/lib/ar/mapPicture.ts`

**Interfaces:**
- Produces: `useMapPicture({ thumbnailUrl?: string | null; styleUrl: string | null; at: { lng: number; lat: number; zoom: number } | null }): { src: string | null; drawing: boolean }` — thumbnail wins; else `snapshotManager.takeSnap({ styleURL, centerCoordinate, zoomLevel: zoom - 1, width: 160, height: 104, writeToDisk: true, withLogo: false })`, one at a time, 20 s timeout → `null`; cached in memory and AsyncStorage (`"wadzzo-map-snapshot:" + styleUrl + "@" + rounded place`, lng/lat 2 dp, zoom integer); `forgetPicture(key)` for an `Image` load error. `defaultMapPicture(at, theme): string | null` — Mapbox Static URL for `light-v11`/`dark-v11`, 320x208@2x, no marker, null without `EXPO_PUBLIC_MAPBOX_TOKEN`.

- [ ] Step 1: implement; typecheck clean.
- [ ] Step 2: commit with Task 5.

### Task 5: Maps & layers sheet

**Files:**
- Rewrite: `apps/mobile/src/components/map/LayerSheet.tsx`
- Modify: `apps/mobile/src/app/(tabs)/map.tsx` (props)

**Interfaces:**
- Consumes: Tasks 2–4; `useMapLayer` actions; `chipLabels`, `layerIcon`.
- Produces: `LayerSheetButton({ layers, loaded, regularCount, at })` (badge = layers on, label "Maps and layers" / "Maps and layers, N layers on").

- [ ] Step 1: sheet = header "Maps & layers"; "MAPS" horizontal `ScrollView` of cards (Default first with `defaultMapPicture`, by "Your map"; then each map, by brand name or "Wadzzo", LIVE badge when `isLive`, check + green border when on); skeleton cards while `loading`; picture skeleton while `drawing`; gradient + map icon when no picture.
- [ ] Step 2: "Layers on {name}" + one Show all / Hide all (`setAll(!allOn, ids)`); bordered list: Regular drops (`regularCount`), then layers (icon badge, label, brand avatar + name, `{n} drops`, " · All maps" when `allMaps`); eye button trailing (filled `Eye` when on, `EyeOff` when off); dimmed rows when off; row skeletons while `!loaded`; hints "Everything is hidden…" / "No brand layers on this map near you yet."
- [ ] Step 3: map.tsx passes `loaded`, `regularCount = pins.filter(p => !p.layer).length`, `at` from the camera's last idle view.
- [ ] Step 4: typecheck + lint clean; commit `feat(mobile): Maps & layers sheet like the web's`.

### Task 6: See it running

- [ ] Step 1: if an iOS simulator and a dev build exist, run the app against the local fan app (`EXPO_PUBLIC_API_URL`), open the sheet, switch to a custom map, toggle eyes, flip theme. Otherwise report that it wasn't seen on a device.
- [ ] Step 2: update `docs/layers/README.md` (mobile bullet) and push only when the user asks.
