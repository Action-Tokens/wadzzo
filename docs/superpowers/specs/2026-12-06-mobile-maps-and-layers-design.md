# Mobile: custom maps + Maps & layers sheet

Approved 2026-12-06 (chat). Small change, short design.

## Intent
Fans on the mobile app get what fans on the web app have: switch to a brand's or the platform's
published custom map, and see "Layers on <map>" that respect each layer's "Show on maps".
Today mobile only shows Default and lists every layer from every map.

## Goals / non-goals
- Goals: map cards (Default + custom maps), custom map style on the map, `map=` on pins/layers
  requests, the web sheet's layout (eyes, Show all / Hide all, "All maps" note), skeletons,
  drawn pictures for maps without a thumbnail.
- Non-goals: 2D/3D moves into the sheet (it stays on the rail); the AR camera view, trails and
  directions screens get no map picker (they follow the active map's pins only).
- Anti-goals: break a store build's API contract; change an existing /api/mobile/v1 route.

## Approaches
1. **Chosen:** new additive `GET /maps` route (`maps.list` / `viewerMaps`) + mobile reads the
   style from `/api/maps/:id/style/:theme?v=N` as `styleURL`. No server change elsewhere.
2. Ship the style JSON inside `/maps`: fewer requests, but big payloads and no HTTP caching.
3. Mobile-only, hard-coded maps: no.

## Decisions
- Active map saved on the device (zustand persist); never picked → the platform's live map,
  as on the web (`resolveViewerMap` rule). A saved map that's gone falls back the same way.
- Custom map: `styleURL = SERVER_URL + /api/maps/<id>/style/<theme>?v=<version>`; 3D locked
  (flat) when `has3d` is false; the rail button shows it locked.
- Pins and layers queries send `map=<id|default>`; their query keys include it.
- Pictures: `thumbnailUrl`, else an `@rnmapbox` `snapshotManager` snapshot of the style at the
  fan's place, cached on the device per style URL + rounded place. Default card: Mapbox Static
  image of light/dark-v11 at the fan's place.
- Mobile has no workspace packages: types and the style path are copied into the app.

## Left to the builder
Exact spacing/colours (match the existing mobile sheet tokens), skeleton shapes.
