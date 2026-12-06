# Mobile Brand Page Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The mobile brand page opens on a map hero of that brand's live drops (brand's live custom map, else Default), with chips to switch maps and a full-screen brand map.

**Architecture:** Two optional query params on existing mobile routes (`/maps?creatorId=`, `/pins?brandId=`) expose what website embeds already use. A `useBrandMap(brandId)` hook holds the brand's maps, the picked map (component state) and the brand's pins on it; `BrandMapHero` (non-interactive) and the new `brands/[id]/map` screen (interactive, `PinSheet`) draw it.

**Tech Stack:** Expo 57 / RN 0.86, `@rnmapbox/maps` 10.3 (`MapView`, `Camera` bounds, `MarkerView`), TanStack Query 5; vitest in `packages/api`.

**Spec:** `docs/superpowers/specs/2026-12-06-mobile-brand-page-map-design.md`

## Global Constraints

- Mobile API: only add optional params; without them `/maps` and `/pins` behave exactly as now.
- Chips: Default + the brand's own maps (`owner.kind === "brand"`). Opens on `defaultId` only if that map is the brand's own, else `"default"`.
- The brand page never changes the main map's saved choice (`useActiveMapStore`).
- The hero takes no gestures (page scroll stays smooth).
- Copy: "No drops on this map yet". Mobile docs note the web brand page has no map (intentional).
- No Claude attribution in commits.

## Review Focus

- Brand with no published maps: chips show only Default (or no chip row), hero shows Default. → Task 2 hides the row when only Default.
- Brand with zero live pins on the picked map: overlay "No drops on this map yet", camera on the fan's place (or `FALLBACK_CENTER`), no crash on empty bounds. → Task 2.
- Pins spread across the world (bounds span huge): camera fits with padding, min zoom 1. → Task 2 `fitFor`.
- `/maps?creatorId=` fails (older server): Default only, pins still load. → Task 2 query error = Default.
- Full-screen pin tap → Capture/Directions open the existing screens. → Task 3.

---

### Task 1: API params for brand maps and brand pins

**Files:**
- Modify: `packages/api/src/ar/mobile/routes.ts` (`/pins`, `/maps`)
- Test: `packages/api/src/__tests__/layers.test.ts` (`describe("mobile /pins contract")`)
- Modify: `apps/mobile/docs/02-api.md`

**Interfaces:**
- Produces: `GET /maps?creatorId=<id>` → `caller.maps.list({ creatorId })`; no param → `caller.maps.list()`. `GET /pins?brandId=<id>` → `pins.list({ …, brandId })`; absent → no `brandId` key.

- [ ] Step 1: tests `it("passes ?brandId= through")` (`input.brandId === "B1"`; without it `input.brandId` undefined) and `it("/maps?creatorId= lists one brand's maps")` (`list` called with `{ creatorId: "C1" }`; without, called with no args).
- [ ] Step 2: `pnpm --filter @wadzzo/api exec vitest run src/__tests__/layers.test.ts` → the two FAIL.
- [ ] Step 3: implement both params.
- [ ] Step 4: `pnpm --filter @wadzzo/api test` → all pass; `tsc --noEmit` clean.
- [ ] Step 5: document both in `02-api.md`; commit `feat(api): mobile brand maps and brand-only pins`.

### Task 2: `useBrandMap` + `BrandMapHero` on the brand page

**Files:**
- Create: `apps/mobile/src/lib/ar/brandMap.ts`
- Create: `apps/mobile/src/components/brand/BrandMap.tsx` (`BrandMapHero`, `BrandMapChips`, shared `BrandPinsMap`)
- Modify: `apps/mobile/src/app/brands/[id].tsx`

**Interfaces:**
- Consumes: `ViewerMap`, `DEFAULT_MAP`, `mapStyleUrl` (`lib/ar/activeMap.ts`); `mapStyleFor`, `useMapMode`, `useResolvedTheme`; `PinMarker`; `useGeolocation`, `FALLBACK_CENTER`.
- Produces: `useBrandMap(brandId: string | null, initialMapId?: string): { maps: ViewerMap[]; mapId: string; setMapId(id: string): void; map: ViewerMap | null; pins: ArPin[]; loading: boolean; styleURL: string }` (query keys `["brandMaps", brandId]`, `["brandMapPins", brandId, mapId]`; pins = `/pins?brandId=&map=` with no area; maps error → `[]`). `fitFor(pins: ArPin[], fallback: Coords): { bounds?: { ne: [number, number]; sw: [number, number] }; center?: [number, number]; zoom?: number }` (0 pins → fallback at zoom 12; 1 pin → it at 14; else bounds). `BrandPinsMap({ brandMap, interactive, onSelect?, selectedId?, padding })`; `BrandMapChips({ brandMap })` (null when only Default); `BrandMapHero({ brandId, brandMap, onExpand })`.

- [ ] Step 1: hook + `fitFor`; typecheck clean.
- [ ] Step 2: hero: 300 px + safe-area top, `BrandPinsMap` with `scrollEnabled/zoomEnabled/rotateEnabled/pitchEnabled={false}`, gradient fade into `ar-bg` at the bottom, back/share glass buttons (moved from the page header), expand button (`Maximize2`) bottom-right, chips row bottom-left, skeleton while `loading`, overlay "No drops on this map yet" when `!loading && pins.length === 0`; whole hero `Pressable` → `onExpand`.
- [ ] Step 3: brand page: hero replaces the cover; avatar overlaps its bottom (`-mt-11` as now); drop the "On map" button (Follow full width + share icon button); `onExpand` → `router.push({ pathname: "/brands/[id]/map", params: { id, map: brandMap.mapId } })`; keep stats, About, tabs, grid.
- [ ] Step 4: `npx tsc --noEmit` + `npx expo lint` on the new/changed files → clean.
- [ ] Step 5: commit `feat(mobile): brand page opens on a map of the brand's drops`.

### Task 3: Full-screen brand map

**Files:**
- Create: `apps/mobile/src/app/brands/[id]/map.tsx`
- Modify: `apps/mobile/src/app/brands/[id].tsx` → move to `apps/mobile/src/app/brands/[id]/index.tsx` (Expo Router: a folder route needs `index`)
- Modify: `apps/mobile/docs/05-screens.md` (brand page + map screen; note the web differs)

**Interfaces:**
- Consumes: Task 2's `useBrandMap`, `BrandPinsMap`, `BrandMapChips`; `PinSheet` (`pin, fix, onClose, onCapture, onDirections`).
- Produces: route `/brands/[id]/map`.

- [ ] Step 1: screen: full-bleed interactive `BrandPinsMap`, back button + brand name/avatar glass pill top, chips bottom, `PinSheet` for the tapped pin; Capture → `requireAuth("collect", …)` then `/ar?target=`; Directions → `/directions/[id]?mode=`. The picked map carries over from the brand page via `?map=` param.
- [ ] Step 2: typecheck + lint clean; `/brands/<id>` still resolves (index move).
- [ ] Step 3: commit `feat(mobile): full-screen brand map`.
