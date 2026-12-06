# Mobile brand page: map hero

Approved 2026-12-06 (chat, layout A). Small change, short design.

## Intent
A fan opening a brand on mobile sees that brand's drops on a map at a glance, on the brand's
own custom map, and the page feels premium. Today it's a cover image and a card list.

## Goals / non-goals / anti-goals
- Goals: map hero with only this brand's live pins; chips to switch between Default and the
  brand's own published maps; opens on the brand's live map, else Default; tap → full-screen
  brand map (pan/zoom, chips, pin sheet); the rest of the page tidied around it.
- Non-goals: the web brand page (stays a list; mobile intentionally differs — noted in mobile
  docs); platform maps on the brand page; layers on the brand page.
- Anti-goals: changing an existing mobile API contract; janky scrolling (the hero must not take
  gestures); changing the main map's saved map choice.

## Approaches
1. **Chosen:** reuse `maps.list({ creatorId })` and `pins.list({ brandId, map })` (website embeds
   use them) via two optional query params on `/maps` and `/pins`.
2. A new `/brands/:id/map` endpoint bundling maps + pins: one request, but duplicates logic.
3. Filter the main map's loaded pins on the device: misses pins outside the loaded area.

## Decisions
- Chips: Default + `maps.filter(owner.kind === "brand")`. Opens on `defaultId` only when that map
  is the brand's own; otherwise Default. Choice lives in component state only.
- Hero: ~300 px under the status bar, non-interactive MapView, camera fitted to the pins'
  bounds (one pin → zoom 14; none → the fan's place or a world view with a "No drops on this
  map yet" overlay); back / share glass buttons; expand button; chips along the bottom edge.
- Full screen: `src/app/brands/[id]/map.tsx`, interactive, same chips, `PinMarker`s, the
  existing `PinSheet` (Capture → AR, Directions → directions screen).
- Cover image and the "On map" button are dropped; avatar overlaps the hero's bottom edge.
- Skeleton while maps/pins load; theme-aware styles (custom: `mapStyleUrl`, Default: the app's
  2D style).

## Left to the builder
Exact spacing and shadows, chip styling (match the app's pills), skeleton shapes.
