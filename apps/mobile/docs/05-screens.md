# 05 · Screens

Every screen exists on the web; the web screen is the spec. Below: route, web
source, and what must hold on native. "🔒" = the action opens the AuthGate
when signed out; viewing never does.

## Navigation

```
(tabs)                      pushed (tab bar hidden)
 ├ Map         /map          ├ /ar         AR mode   ┐ AR | QR switch on top,
 ├ Cards       /collection   ├ /scan       QR mode   ┘ router.replace between them
 ├ [AR]  ──────────────────▶ ├ /collection/[id]
 ├ Bounty      /bounty       ├ /brands/[id]
 └ Brands      /brands       ├ /bounty/[id]
                             ├ /directions/[id]
 Avatar (top-right) ───────▶ ├ /profile
                             └ /auth/*  (sheet)
```

The AR tab button opens `/ar`; the tab stays lit on `/scan`. Profile is not a
tab (freed the slot for Bounty) — it's the avatar in every root header.

## Map — `/map` (web `pages/map.tsx`)
- Full-bleed Mapbox; GPS pill + filter chips (All · Following · Collectible ·
  Collected) across the top; avatar top-right.
- Right rail: recenter/refresh capsule, auto-collect ⚡ toggle 🔒, compass-map
  toggle. (No QR button — QR lives behind the AR tab.)
- Pins as **PinMarker** hex medallions (4 visual states). Tap → **PinSheet**.
- **NearbyStrip** rail above the tab bar; tapping flies the camera + opens the sheet.
- PinSheet primary action flips with proximity: inside 75 m **Capture** (→ `/ar?target=id`) 🔒, outside **Directions**.
- Auto-collect (setting on): claim eligible pins in range while the app is open and queue toasts. **Foreground only** (decided) — "While using" location permission.
- Location denied → **LocationGate** with per-platform steps and "Open Settings" (`Linking.openSettings()`).

## AR — `/ar` · QR — `/scan`
See 06-ar-qr.

## Collection — `/collection` (web `pages/collection/index.tsx`)
- Header "Your binder / Collection" + sort key (Newest · Rarest · Brand).
- Stats row: Cards · Brands · Best pull. Search.
- 2-col grid of HoloCards, infinite scroll (24/page). Signed out → pitch + Connect.

## Card — `/collection/[id]` (web `pages/collection/[id].tsx`)
- PackOpening on first view, then the card with gyro foil.
- Provenance (where, when, method), scarcity (serial / supply; omit denominator when uncapped), redeem code + QR, "View in AR".
- "View in AR" → Viro scene in single-pin mode (`/ar?pin=id`), range ignored.

## Bounty — `/bounty`, `/bounty/[id]`
Exactly the web design (Explore/Joined, Needs you, filter chips, cards; detail
with Brief · Mine · Chat · Talk, pinned state-machine CTA, composer in the
bottom bar on Chat/Talk, EntrySheet with per-file progress, winner confetti).
Native additions (approved): attach from **camera** directly, alongside the
library. `KeyboardAvoidingView` for composers.

## Brands — `/brands`, `/brands/[id]`, `/brands/[id]/map`
List with search + All/Following; detail opens on a **map hero** (mobile only;
the web brand page has a cover and no map — intentional): only this brand's
live drops, fitted in and grouped when zoomed out (as on the main map), on the
brand's live custom map (else Default). Down the map's right side, centred, a glass pill
with a column of picture tiles picks the map (top to bottom: Default, then the brand's
own published maps; four show, more scroll, with chevrons to jump to the top /
bottom); a tapped tile's name and drop count show beside it for a moment,
then fade
(`/maps?creatorId=`, `/pins?brandId=&map=`; every map's drops load up front, so
switching is instant). The choice is the page's alone (the main map's saved map
is untouched). The hero is still (the page scrolls over it); tap it, ⤢ (by Share) or a drop
for `/brands/[id]/map`: full screen, pan/zoom, the same column (bigger, named tiles), the
pin sheet (Capture, Directions; a drop tapped on the hero opens with its sheet
up). Then one compact identity row: avatar on the map's edge, name ✓ +
@handle · region, a small Follow 🔒 at the end (with phase labels: Preparing →
Approve in wallet → Confirming); stats on one line (followers · live · you
hold); the bio in two lines with more / less; Live drops / Your cards grids
(24 per page).

## Hunts — `/hunts`, `/hunts/[id]` (web `/hunts`, `/hunts/[id]`)
- Treasure hunts (repo `docs/hunts`). **Hunts** shortcut under Events on the map. List: Near you / Mine (sign-in).
- Hunt page: paper map with progress, distance and time, the puzzle, the reward, the spots with clues; one action: Start hunt, Open camera / Directions, Claim your reward, then "See it in my collection" (the app has no wallet-claim flow).
- Map: each hunt's dashed way, a puzzle piece per spot and a flag at the start (from zoom 11). A spot is never a coin; only the fan's next spot is offered.
- Camera: the next spot is a 3D puzzle piece with the spot's picture; the clue at the top, the puzzle in the corner (tap to enlarge); a taken piece flies in; the finish sheet shows once.

## Directions — `/directions/[id]`
Mapbox route line (walking default; driving/cycling toggle) using Mapbox
Directions API, ETA per mode, "Open in Maps" (Apple/Google) as a fallback.

## Profile — `/profile`
Back button, balance (platform asset), identity (+ **Edit profile**: avatar,
cover, name, bio — approved native addition), totals, rarity breakdown,
latest pulls rail, settings (Auto-collect, Following only, Haptics, Sound,
Appearance), Sign out, **Delete account**. Signed out → the pitch screen with
"Connect".

## Auth — `/auth/*`
See 03-auth.

## Global states (every screen)
- **Loading**: skeletons shaped like the content.
- **Empty**: the web's exact copy.
- **Error**: inline danger panel with Retry; never a blank screen.
- **Offline**: a slim banner under the status bar; cached data stays visible (TanStack Query persistence).
- **Deep links**: `wadzzo://…` and universal links `https://<host>/scan?pin=`, `/collection/:id`, `/bounty/:id`, `/brands/:id` open the matching screen. A printed QR scanned with the phone camera opens the app and claims (web `/scan?pin=` behaviour).
