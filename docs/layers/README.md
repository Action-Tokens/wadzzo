# Map layers

A map layer groups a brand's drops by kind (Hospitals, Schools, Sports…) so fans can switch them on one at a time. Code comments that say `docs/layers` point here.

## The rules

- **Brands make their own layers**, from the layer switcher on their base map. There is no admin page.
- **Names are free.** One brand, or two different brands, can each have a "Hospital". A brand can have up to 30 layers (`MAX_LAYERS_PER_BRAND`).
- **One layer per pin, hotspot or hunt, or none.** Something with no layer is _regular_.
  - A hotspot's drops are in the hotspot's layer, later ones included (the worker copies the hotspot's layer onto each drop). Changing a hotspot's layer moves all of its drops.
  - A hunt is in a layer as a whole. Its new stops are made in that layer; changing the hunt's layer moves the stops it made. Existing pins used as stops keep their own layer.
- **Deleting a layer** makes what was in it regular again (the foreign keys are `ON DELETE SET NULL`).
- **Fans see regular things by default.** The Layers button on the fan map's right-hand rail opens **Layers** (web and mobile): a small 2D / 3D switch in the header (web; on mobile 2D / 3D stays on the rail), then **Show on the map**: **Regular drops** (on by default) and one row per brand layer with live drops nearby (its icon and name, a map icon when it has its own map design, the brand's name and logo, "1 drop"), each with an eye to show or hide it, and one **Show all** / **Hide all** button. Skeletons while the layers load. Several layers can be on at once; the map shows regular drops (if on) plus every layer that's on, pins and hunt lines. When two layers share a name, the brand is added ("Hospital · Acme"). The button shows how many layers are on. The All / Following / … filter still applies. The map and the AR camera use the same choice. It isn't saved, so the map always opens on regular drops and the base look. The Hunts list screen still lists every hunt.
- **A layer can have its own map design** (see Layer designs below): turning it on changes how the map looks, turning it off changes it back.
- **Map style.** The map's right-hand rail has a 2D / 3D button, between the compass and Layers (web and mobile). On the web the map type and terrain are under Map in Settings, which also has 2D / 3D (the hunt and directions maps keep their own button); on mobile 2D / 3D is only on the rail (the Map section in Settings is gone).

## Brand pages (fans, web and mobile)

- A brand's page opens on a **map of its live drops** (web: at the top of the page, with an expand button for full screen; mobile: the hero, opening the full-screen brand map).
- The map has the fan map's **Layers** button and sheet, on that brand's layers only: **Regular drops** (on) and each of the brand's layers with live drops (off), an eye on each, Show all / Hide all. The badge counts the layers on. The button isn't shown when the brand has no layers.
- What's on shows on the page's map, its full-screen map **and its drops list** ("Live drops" / "Your collectibles" and their counts). The stats (live, you hold) still count every drop.
- **The look** follows the same rule as the fan map, with the brand's base look as the fallback.
- The choice is kept while on the page (mobile: shared with the full-screen map) and starts over on regular drops each time the page opens.
- Web: `apps/ar/src/lib/ar/brand-layers.ts` (tested in `brand-layers.test.ts`), `components/brand/BrandDropsMap.tsx`, `components/brand/BrandLayerSheet.tsx`; the sheet is `components/map/LayerSheet.tsx`'s `MapLayers`. Mobile: `apps/mobile/src/lib/ar/brandLayers.ts`, `lib/ar/brandMap.ts`, `components/brand/BrandMap.tsx` (`BrandLayersButton`); the sheet is `LayerSheet` with a `control`.
- Server: `pins.byBrand` takes `layers: { regular, ids }` (left out = every drop) and `pins.layers` takes `brandId`; the mobile route `GET /brands/:id/pins` takes `?show=none,<layer id>,…` (`parseLayerShow`, `inLayerShow` in `packages/api/src/shared/layers.ts`). The mobile app's layers come from the brand's drops (each has its `layer`) and their designs from `GET /layers`, so it needs nothing else new.

## Brand portal (Pins › Map)

- **Layers panel** (left of the map; a sheet on phones). One toolbar button names the layer the brand is in and opens or folds it (remembered per device). It lists the brand's layers, then **Regular pins** (no layer). Each row has an eye, the layer's edit button and a design button: **Design** ("Give Food stalls its own map design" / "Open Food stalls's map design"), **Draft** when its design isn't published yet, and on Regular pins **Base look** (how the map looks when no designed layer is on). There is no map list: a map design belongs to a layer. Spec: `docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md`.
- **The layer picked is the one the brand is in**: the map shows its pins, hotspots and hunts, and everything made there goes in it: new pins, hotspots drawn, and new hunts. The edit button opens the layer dialog: name, icon, colour, **Map design** (Add a design / Edit design / Remove design; editing only) and delete ("Its 3 pins stay on the map as regular ones. … Its map design is deleted too.").
- **Eye buttons** on every row, Regular pins included: show or hide that layer's drops, so the brand can see several layers at once, and load or unload its map design (the same look rule as fans). Other layers start off; the picked one starts on, and its eye can hide it too (new drops still go in it; picking a layer shows it again). The toolbar button shows "+N" for the others on. While the layers load, the panel shows a skeleton.
- **New layer** is at the foot of the panel. The panel also has 2D / 3D. It steps aside while a form card, Hunt mode or hotspot drawing uses the left side.
- **Admins** (Admin › Map) with several brands picked see all their pins, in every layer, without the Layers panel: a layer is one brand's.
- **Admins** (Admin › Map): pick one brand at the bottom of the menu, and the map is the brand's own Map acting for it: its pins, hotspots, hunts and layers (create, edit, delete), floating cards that create for it (pins through the admin create, approved straight away), and hunts built for it. Templates stay the signed-in brand's own, so they aren't offered there.
- **Forms open as floating cards** on the left of the map, like the hunt builder, instead of going to a new page:
  - Click the map (or **New pin**, or a searched place's drop button): a new-pin card. While it's open, a map click moves the pin. The card is in steps (Details, Look, Collect, Schedule) with Back / Next; see "Step panels" in [`docs/hunts/README.md`](../hunts/README.md#step-panels).
  - Draw a hotspot: a new-hotspot card. A hotspot template still opens its page.
  - **Edit** in a pin's or hotspot's details: an edit card. A map click moves a pin being edited.
  - A new-pin card starts from the last pin made in a card (all but its spot and layer), with **Clear** to start blank. This is kept for the session only.
  - The full pages (`/pins/new`, `/pins/[id]/edit`, `/pins/hotspots/new`, `/pins/hotspots/[id]/edit`) are still there and take `?layer=<id>`.
- **New forms take the layer from the switcher**, with no field to change it: a new pin, a new hotspot and a new hunt go in the layer picked on top (changing the switcher while a card is open moves the new one too). A read-only note ("This pin goes in layer …") shows which, when one is picked. The full `/pins/new` and `/pins/hotspots/new` pages take it from `?layer=<id>`.
- **Edit forms keep a "Map layer" field** (shown once the brand has a layer), to move something to another layer: edit pin, edit hotspot, and the hunt builder's Details tab for a saved hunt. A hotspot's drop has no field; it follows its hotspot.
- The Pins list shows each pin's layer.

### The assistant

The brand assistant (docs/assistant) works in the picked layer too: its chip says "Working in
<layer>" (or Regular drops), what it makes goes in that layer, its pin and hotspot lists stay in
it unless the brand says "all layers", and the layer's name guides what it searches for. A layer
id that is gone or not the brand's counts as Regular.

## Layer designs

Brands design maps in the map editor (`docs/map-editor/README.md`), and every design belongs to something: a **layer** (`CustomMap.layerId`, at most one design per layer, deleted with the layer), or its owner's **base look** (`isLive`, no layer: a brand's, or its platform's, made from Admin › Platforms › Design base look). The editor's title says which ("Design for layer Food stalls", "Base look"); Publish says who sees it ("Anyone who turns on Food stalls sees it the next time they load the map.").

- **The look** is the design of the **last layer turned on** that has a published design; with none, the base look (the brand's when on a brand's page or map, else the platform's), else the app's own map. The order is the order layers were turned on (the `layers` array of the fan's view; the brand's `useSelectedLayer` store keeps `order`).
- **The other designed layers that are on add their drawings** on top of the look, without reloading the map: their drawn parts (`wz-draw-*`) are copied in as `wz-draw-ov-<design>_<theme>_<version>-*` sources and layers (`drawingsOf`, `syncDrawings`; mobile adds them with `<Style json>`).
- An unpublished design changes nothing. A design whose style can't be loaded is skipped (an overlay) or falls back to the app's map (the look).
- Shared helpers: `packages/map-style/src/layer-designs.ts` (`lookLayerId`, `pickLayerDesigns`, `drawingsOf`, `syncDrawings`, `loadOverlayDrawings`); mobile carries small copies in `apps/mobile/src/lib/ar/layerDesigns.ts`.
- A website embed shows its brand's base look (else its platform's, else the app's map).

## Data

| Model           | Field                                        | Notes                                                                                                    |
| --------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `PinLayer`      | id, platformId, creatorId, name, icon, color | Owned by a brand (`ON DELETE CASCADE` with the brand)                                                    |
| `CustomMap`     | `layerId` (unique), `isLive`                 | The layer's map design (`ON DELETE CASCADE` with the layer); no layer + `isLive` = the owner's base look |
| `LocationGroup` | `layerId`                                    | Nullable. `ON DELETE SET NULL`                                                                           |
| `Hotspot`       | `layerId`                                    | Nullable. `ON DELETE SET NULL`. Copied to each drop                                                      |
| `Hunt`          | `layerId`                                    | Nullable. `ON DELETE SET NULL`                                                                           |

Migrations: `packages/db/prisma/sql/2026-11-11-pin-layers.sql` (additive; apply before deploying the code), `2026-12-07-layer-designs.sql` (`CustomMap.layerId`; apply before deploying layer designs) and `2026-12-07-drop-layer-map-links.sql` (drops `PinLayerMap`, `PinLayer.onDefault` and `MapEmbed.mapId`; apply only **after** the code without them is deployed everywhere: older code still reads them). The old `2026-12-05-layer-on-default.sql` added what the last one drops.

## Where the code is

- Schemas: `packages/schemas/src/layer.ts` (icons, colours, `createLayerSchema`, `updateLayerSchema`, `layerIdInput`). `layerId` is on the hotspot, pin-edit and hunt schemas.
- Brand API: `packages/api/src/brand/routers/maps/layer.ts` (`list` with each layer's `design`, `create`, `update`, `delete`, `base`); map designs are `maps.custom.*` (`create` with `for: { layerId } | { base: true }`, `baseId`). The pin, hotspot and hunt procedures take `layerId`, checked by `checkLayer` (`packages/api/src/shared/layers.ts`): only the brand's own layers are allowed. Left out means "no change" on edits.
- Fan helpers: `packages/api/src/shared/layers.ts` (`layerFilterWhere`, `mapLayerChips`).
- Brand UI:
  - `apps/brand/src/features/pins/layers/`: the selected-layer store, the layer dialog (its copy in `layer-dialog-text.ts`), the form field and `LayerTag`.
  - `apps/brand/src/features/maps/maps-layers-panel.tsx`: the Layers panel and its toolbar button; `use-layer-designs.ts` and `components/map-kit/overlay-drawings.tsx` load the designs.
  - `apps/brand/src/ui/form-card.tsx` (card mode for `FormPage` and `FormSection`).
  - `features/pins/map-form-card.ts` (which card is open) and `features/pins/last-pin.ts`.
  - The base map (`features/pins/map-view.tsx`) wires them in.
- Fan web: `apps/ar/src/lib/ar/layers.ts` (`inLayer`, `huntInLayer`), `lib/ar/layer-designs.ts` (`useFanLayerDesigns`), `components/map/OverlayDrawings.tsx` and `components/map/LayerSheet.tsx`.
- Mobile: `apps/mobile/src/lib/ar/layers.ts`, `lib/ar/layerDesigns.ts` (the look and overlays, `GET /api/mobile/v1/maps/base`) and `components/map/LayerSheet.tsx`. A brand page's map has its own Layers sheet (Brand pages, above). The mobile map draws only the hunt being followed, so it doesn't filter hunts.
- Icons are listed in three places that must match: `LAYER_ICONS` (schemas), `packages/ui/src/patterns/layer-icon.tsx`, and the mobile `layers.ts`. A test checks that they do.

## Fan API (backward compatible)

The App Store build must keep working, so the filter is opt-in:

- `GET /api/mobile/v1/pins` with no `layer` returns every pin, layer pins included, exactly as before. Each pin now also has an optional `layer: { id, name, icon, color } | null`.
- `?layer=none` returns regular pins only. `?layer=<chip id>` returns only that layer's pins.
- `GET /api/mobile/v1/layers?lat=&lng=&radiusKm=` returns the layers: `[{ id, name, icon, color, brand, brandImage, pinCount }]`, ordered by name and then brand (`brandImage`, the brand's logo, `allMaps`, now always true, and `design`, the layer's published map design `{ id, version, has3d }` or null, were added later; older apps ignore them).
- `GET /api/mobile/v1/maps/base?creatorId=` (added later) gives the base look, `{ id, version, has3d }` or null. Older builds still call `GET /maps` (now only the base look, live) and send `map=` with pins and layers, which is ignored: every layer shows on every map.
- Hunts (`/hunts`, `/hunts/:id`) gain an optional `layerId`. Nothing else changes, and every hunt still comes back.

New mobile builds filter on the device, so they also work against an older server. There, every pin counts as regular, and a failed `/layers` request just means no chips. The website embed sends no `layer`, so it shows every pin.
