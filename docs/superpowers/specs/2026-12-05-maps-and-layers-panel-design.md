# Maps & layers panel on `/pins` — design

Date: 2026-12-05. Status: approved in conversation ("okay now apply").

## Why

On the brand portal's map (`/pins`) the custom map and the pin layer are two separate toolbar
buttons (Map menu, layer switcher), and linking a layer to a map is hidden in each layer's edit
dialog ("Show on maps"). Brands have to go through a long process to work on "Map A with its
layers". The owner wants maps and layers as one feature.

## What the brand sees

One docked **Maps & layers** panel on the left of the map (desktop), a sheet on phones. The
toolbar's Map menu and layer switcher are replaced by one button that names what's open
("Map A · Food stalls") and opens / folds the panel.

```
┌ Maps & layers ─────────────[«]┐
│ [thumb] Map A     Live    ✎    │  ← open map, expanded
│    ◉ Food stalls          👁   │
│    ○ Stages               👁   │
│    ○ Hospitals  All maps  👁   │  ← a layer on every map, listed under each map
│    ○ No layer (regular)   👁   │
│ [thumb] Map B · 4 layers  ✎    │  ← collapsed; click → Map B
│ [thumb] Default · 1 layer      │
│ [thumb] Map C   Draft     ✎    │  ← not published: can't be opened, layers listed
│ View 2D | 3D                   │
│ + New map  + New layer  Manage │
└────────────────────────────────┘
```

Rules:
- **The map you see is the map you picked**: clicking a map row, or a layer row inside a map
  that isn't open (that opens the map and picks the layer). The eye buttons only add pins on the
  map that's open; they never change the background.
- No "On every map" section: each map lists every layer that shows on it (its own and the
  shared ones, tagged **All maps**). A shared layer is the same layer everywhere: picking it or
  its eye is shared.
- Picked layer = where new pins / hotspots / trails go (unchanged).
- **New layer** while a custom map is open is linked to that map by default; the dialog still
  offers All maps / Some maps. On Default it's All maps (a layer can't be Default-only).
- Thumbnail: the map's published thumbnail; Default uses the Mapbox static preview (as today).
- Draft (unpublished) maps: listed, dimmed, with Edit; they can't be opened (no published style)
  but their layers are listed and editable, not pickable.
- Platform maps the brand may use are listed after the brand's own (as the Map menu does now).
- Panel hides while a form card, trail mode or hotspot drawing is open (they use the left side);
  the toolbar button stays.
- Admin › All maps (acting for a brand): same panel for that brand; no New map / Customize
  (as today: `canCreate=false`).

## Approaches considered

1. **Tree panel, map picks the background (chosen).** Predictable; one place for everything.
2. Owner's first idea: the background follows the last layer switched on; a shared layer shows
   Default. Rejected: switching on a shared layer to look at its pins would throw the brand off
   their map.
3. Keep two buttons, add map grouping inside the layer switcher. Rejected: still two places.

## Decisions taken by the builder (owner may correct)

- A layer may still be on several maps (database is unchanged, `PinLayerMap`). Such a layer is
  listed under each of its maps. The edit dialog keeps the "Some maps" checklist.
- No API or database change; fans' rules (docs/map-editor D6) are unchanged.
- Panel open/folded is remembered per device.

## Non-goals

- Fan web / mobile / embeds: unchanged.
- The map editor (`/pins/editor/...`): unchanged.
- Making the Publish button work on slow database connections (separate issue).

## Where the code goes

- New: `apps/brand/src/features/maps/maps-layers-panel.tsx` (panel + toolbar button).
- Reused: `useActiveMap`/`setActiveMap`, `useSelectedLayer`, `useBrandLayers`, `LayerDialog`
  (new `defaultMapIds` prop), `layerVisibleOnMap`, the Map menu's tile/thumbnail code.
- `features/pins/map-view.tsx`: toolbar uses the new button; panel rendered on the left.
- Old `MapMenu` and `LayerSwitcher` removed once nothing uses them.
- Docs: `docs/layers/README.md` (Brand portal section) updated.
