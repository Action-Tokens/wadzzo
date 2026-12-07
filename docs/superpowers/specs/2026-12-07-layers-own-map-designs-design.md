# Layers own their map designs (Layer > Map) — design

Date: 2026-12-07. Status: approved by the user (2026-12-07), including L7 (delete the 4 maps).

## Why

The client (product owner) found the Maps & layers panel "super confusing" (screenshots of the
brand portal panel and the layer dialog's "Show on maps", 2026-12-07). Today a **map design is
the parent** and layers sit inside maps: each map lists its layers, a layer ticks "All maps /
Some maps", draft maps say "Publish first", and the same layer is listed again under every map.

The client wants it the other way round, in their words: "Layer > Map. The map design is
inside the layer. Map designs/map styles don't have layers inside them. So turn a layer on or
off, and its map style loads or unloads." The bar: "so even 5 year olds (AI automated bots)
can understand this workflow."

This is the client's first idea from 2026-12-05 (spec
`2026-12-05-maps-and-layers-panel-design.md`, approach 2, rejected then because a shared layer
would throw the brand off their map). With designs owned by layers there are no shared layers,
so that objection no longer applies.

## Goals

- One idea to learn: **a layer is a group of pins, and it may have its own map design.**
- Turning a layer on loads its design; turning it off unloads it.
- The same model in the brand portal, the fan web app (`apps/ar`) and mobile.
- Keep the map editor (drafts, publish, versions, AI, Simple/Advanced) as it is.

## Non-goals

- Changing the map editor itself, beyond what it says at the top and what it links back to.
- Giving the map agent (express-wadzzo) or MCP tools layer or design abilities. Neither touches
  layers today.
- Fixing the old `/api/game/locations/consume` endpoint (separate issue).

## Anti-goals (a failure even if it works)

- Any screen where a brand has to understand "which maps is this layer on".
- A layer listed twice, or a "Publish first" dead end on a layer.
- Breaking the App Store mobile build already in fans' hands.

## Decisions (made with the user, 2026-12-07)

| # | Decision |
|---|---|
| L1 | **A design is made inside its layer and belongs only to it.** One design per layer, optional. No separate map list and no map switcher. |
| L2 | **Several designed layers on at once:** the **base look** (colours, roads, buildings, light) comes from the **last designed layer turned on**. The **drawings** (zones, routes, text, shapes) of **every** designed layer that's on stack on top. Pins of every layer that's on show, as today. Turning off the layer that gives the look falls back to the previous designed layer still on, then to the base look. |
| L3 | **Where:** brand portal, fan web and mobile in this change. Embeds follow (see L6). |
| L4 | **How it's built:** keep `CustomMap` (draft/publish/versions) and give it an owner layer. Remove the layer↔map links (`PinLayerMap`, `PinLayer.onDefault`) and the map switchers. |

### Calls I made (correct me)

| # | Call | Why |
|---|---|---|
| L5 | **The "Regular pins" row can have a design too: the base look.** It's what shows when no designed layer is on. Stored as the owner's live map (`CustomMap.isLive`, `layerId` null), which is what "live map" means today. A brand's base look is used in its portal, its brand page map and its embeds. The **fan map** (many brands) uses the **platform's** base look (a platform map, `creatorId` null, `isLive`, edited by platform admins). No base look → today's Wadzzo 3D map. | Keeps one rule ("no layer on → base look") and reuses `isLive` with no new concept. |
| L6 | **Embeds:** the embed editor's "Map" picker goes; an embed shows the brand's base look. `MapEmbed.mapId` is no longer read (dropped in the cleanup migration). | No embed uses `mapId` in production. |
| L7 | **Existing maps:** production has 4, all named "Untitled map", none live, none in an embed, one published (Arnob/IH Test Brand); none linked to a layer. **Delete all 4** in the migration. | Test data; there is no layer to attach them to. The user said yes (2026-12-07). |
| L8 | **Drawings are stacked on the device**, not by building a combined style on the server: the base style loads once, and each other layer's drawn sources and style layers are added or removed as its layer turns on or off. The base style is swapped only when the layer giving the look changes. | Turning a layer on doesn't reload the whole map (no flicker, no lost 3D). |
| L9 | **Order of "last turned on"** is kept per screen in memory, not saved. On open: brand portal = the picked layer is on (as today), so its design shows; fan map = regular drops only, so the base look shows. | Matches today's "isn't saved" rule for fans. |

## Approaches considered

1. **Design belongs to a layer, reuse `CustomMap` (chosen).** Add an owner layer to `CustomMap`,
   drop the links and switchers. Reuses the editor, publish, versions and style endpoint.
2. **Store the design on the `PinLayer` row.** Fewer tables, but drafts, publish, versions and
   rollback would all be rewritten for layers.
3. **Change the screens only.** Keep `PinLayerMap` with one row per layer and make the UI look
   like Layer > Map. Quickest, but the old model stays in the API, mobile and fan app.

## What people see

### Brand portal — Pins › Map, left panel (title: **Layers**)

```
┌ Layers ───────────────── 2D|3D  «┐
│ 👁 ◉ Hospitals      🗺 Design  ✎ │  ← picked (new drops go here); has a design
│ 👁 ○ Schools           + Design ✎ │  ← no design yet
│ 👁 ○ Food stalls   🗺 Draft    ✎ │  ← design not published: pins work, look doesn't change
│ 👁 ○ Regular pins  🗺 Base look ✎ │  ← the base look (L5)
│                                    │
│ [ + New layer ]                    │
└────────────────────────────────────┘
```

- One flat list. No map cards, no "All maps" tags, no "Publish first" box, no New map button.
- **Pick** a layer (row click) = new pins, hotspots and trails go in it, and it turns on
  (unchanged). **Eye** = on/off. Turning on a layer with a published design makes its look the
  base look (L2); its drawings stay while it's on.
- **+ Design** creates the layer's design (template `wadzzo-3d`) and opens the editor.
  **Design / Draft** opens it. The editor's top bar says "Design for layer Hospitals" and its
  back button returns to Pins › Map.
- The toolbar button names what's open ("Hospitals +2").
- The layer dialog keeps name, icon, colour and delete. **Show on maps is removed.** It gets a
  "Map design" line: *None — Add a design* or *Edit design · Remove design*. Deleting a layer
  deletes its design (the dialog says so).
- `/pins/editor` (Manage maps page) goes; its route redirects to Pins › Map. Platform admins
  edit the platform base look from Admin › Platforms (one "Design base look" button).
- Admin › All maps (acting for a brand): the same panel.

### Fan web and mobile — Layers sheet

```
┌ Layers ───────────── 2D|3D ┐
│ 👁 Regular drops            │
│ 👁 Hospitals · Acme   🗺    │  ← 🗺 = turning it on changes the map's look
│ 👁 Food stalls · Acme       │
│ [ Show all ]  [ Hide all ]  │
└─────────────────────────────┘
```

- The Maps row of picture cards goes. Layers with live drops nearby are listed as today, with a
  small map icon when the layer has a published design.
- The map and AR camera use the same on/off choice (unchanged).
- Mobile's saved "active map" goes; mobile opens on the platform's base look.

## Data

Additive migration first (apply before deploying the code), cleanup migration after every app
is on the new code, as the repo does (`packages/db/prisma/sql/`).

**`<date>-layer-designs.sql` (additive):**
- `CustomMap.layerId String? @unique` → `PinLayer` `ON DELETE CASCADE`.
- Delete the 4 existing `CustomMap` rows (L7), with their versions.
- Check (in code, `custom-maps.ts`): a map has a `layerId` **or** is its owner's base look
  (`isLive`), never both; a layer's design has the layer's owner.

**`<date>-drop-layer-map-links.sql` (cleanup, later):** drop `PinLayerMap`,
`PinLayer.onDefault`, `MapEmbed.mapId`.

## API

- `maps.layer.create/update` (`packages/api/src/brand/routers/maps/layer.ts`) and
  `createLayerSchema/updateLayerSchema` (`packages/schemas/src/layer.ts`): drop `mapIds`.
  `list` returns each layer's `design: { id, published: boolean, version, has3d, thumbnailUrl } | null`.
- `maps.custom` (`custom-map.ts`, `server/custom-maps.ts`): `create` takes `layerId` (or
  `base: true` for the base look); `list`, `setLive`, `clearLive` go. Publish, versions, revert,
  AI and the style endpoint are unchanged.
- Fan `pins.layers` (`packages/api/src/ar/routers/pins.ts`): each layer gets `design` (published
  only). `pins.list`/`pins.layers` still **accept** `map` and ignore it. `layerMapWhere` and
  `layerVisibleOnMap` go.
- New fan query `maps.base` (`packages/api/src/ar/routers/maps.ts`): the platform's base look
  (`{ id, version, has3d } | null`). `maps.list` goes from the web.
- `@wadzzo/map-style`: new pure helpers `drawingsOf(style)` → `{ sources, layers }` (the
  `wz-draw-*` parts of a built style) and their removal, used by all three apps (L8). Ids are
  already unique per drawing; prefix with the layer id when adding to be safe.

### Mobile App Store build (must keep working)

- `GET /api/mobile/v1/maps` keeps its shape: it returns the platform's base look as the only
  map (`isLive: true`, `defaultId` its id), or an empty list.
- Layers keep `allMaps`, now always `true`, so an old build shows every layer on that map.
- `map=` on `/pins` and `/layers` is accepted and ignored.
- The new build reads `design` on each layer and stacks drawings (`@rnmapbox` sources/layers).

## Where the code is (what changes)

- Brand: `features/maps/maps-layers-panel.tsx` (rewrite as the flat list), `features/maps/active-map.ts`
  (becomes the "layers on, in order" store), `features/pins/layers/layer-dialog.tsx`,
  `features/pins/map-view.tsx`, `components/map-kit/base-map.tsx` (base style + stacked
  drawings), `features/map-editor/top-bar.tsx` and `publish-dialog.tsx` (no live switch; layer
  name), `features/maps/maps-page.tsx` (removed), `features/embeds/embed-editor-page.tsx` (no Map
  picker), Admin › Platforms (base look button).
- Fan web: `components/map/LayerSheet.tsx`, `MapCanvas.tsx`, `lib/ar/active-map.ts`,
  `lib/ar/layers.ts`, embed page (`app/(bare)/embed/[id]`).
- Mobile: `components/map/LayerSheet.tsx`, `MapCanvas.tsx`, `lib/ar/activeMap.ts`,
  `lib/ar/layers.ts`, `components/brand/BrandMap.tsx` (brand's base look).
- Docs: `docs/layers/README.md` (rules, panel, Show on maps section → "Layer designs"),
  `docs/map-editor/README.md` (D6, D7, P1–P3, §7 superseded by this spec).

## Left to the builder

- Exact copy on buttons and empty states (keep words short and plain).
- How the panel row shows the design state (icon, badge) within the existing UI kit.
- Whether `drawingsOf` reads the published style JSON or the stored `MapDoc` drawings, as long
  as all three apps use the same helper.
- Tests: the L2 order rules (`last on`, fall back on off), the mobile compat responses, and the
  "one design per layer" check.
