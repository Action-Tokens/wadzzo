# Custom map editor — plan and spec

Status: **in progress** (see [Progress log](#progress-log)). This is the source of truth for the custom map editor. Any agent
picking up this work: read this file top to bottom, then the "Before you start" list, then continue
from the first unchecked task in [Phases](#phases). Update the checkboxes and the
[Progress log](#progress-log) as you go. Code comments that say `docs/map-editor` point here.

> **Superseded in part (2026-12-07): layer designs.** A map design now belongs to a pin layer (turning
> the layer on loads it) or is its owner's base look; layers no longer pick maps and there is no map
> switcher. D6, D7, P1–P3 and §7 below are replaced by
> `docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md` and `docs/layers/README.md`
> (Layer designs). `PinLayerMap`, `PinLayer.onDefault`, `MapEmbed.mapId`, `maps.custom.list` /
> `available` / `setLive` / `clearLive` and `layerVisibleOnMap` are gone. The editor itself (§8) is unchanged.

---

## 1. Goal in one paragraph

Brands and admins on the **Wadzzo** and **Clinton County** platforms can design their own maps
inside the brand portal, like Mapbox Studio: change the base map's look (colours, roads, labels,
buildings, light) and draw content on top (zones, routes, text, shapes). They save drafts, publish,
and pick one map as **live**. Published maps show in the brand portal, the public web app (`apps/ar`)
and embeds. Pin layers can be linked to specific maps: a layer's pins show only when one of its
maps is active **and** the layer is switched on. Nothing is stored in Mapbox Studio; maps live in
our database and are served by our API, so only our platforms can use them.

## 2. Decisions already made (with the product owner, 2026-11-18)

| # | Decision |
|---|---|
| D1 | The editor edits **both** the base map look **and** drawn content. |
| D2 | **Admins and brands** can edit. **Brands edit only their own maps.** Platform admins edit their platform's maps and can see and edit every brand map on their platform; root (Wadzzo) admins can do this on every platform. |
| D3 | **Several maps per owner, one is live** (the default). Every publish keeps a version, so rollback is possible. |
| D4 | Published maps show in the **brand portal, public web app (apps/ar) and embeds**. |
| D5 | **Mobile: not now.** Mobile keeps today's map. Design the API so mobile can adopt it later (`@rnmapbox` `styleJSON`). Never break the App Store build's API contract. |
| D6 | *(Superseded 2026-12-07: layer designs.)* **Layers pick their maps.** A `PinLayer` can be linked to one or more maps, or none, which means **All maps**. A linked layer's pins show only when one of those maps is active and the layer is on. Regular pins (no layer) show on every map. |
| D7 | *(Superseded 2026-12-07: layer designs.)* Viewers get a **map switcher** next to the layer switcher. The live map is the default. The layer list filters to fit the active map. |
| D8 | **Build our own editor UI** on mapbox-gl, using open-source libraries (terra-draw, `@mapbox/mapbox-gl-style-spec`, etc.) and **borrowing ideas and small code pieces from Maputnik** (MIT, with credit). Don't fork or embed Maputnik as a whole, and don't embed Mapbox Studio (it can't be embedded, and doing so would share our account). |
| D9 | **Two editor modes:** **Simple** (brand-friendly controls) and **Advanced** (Maputnik parity: every layer property, expressions, filters, sources, JSON editor, inspect, debug). Advanced is open to admins and to any brand that turns it on. |
| D10 | Each map has a **light** and a **dark** look, edited in the same editor with a theme toggle. Drawn content is shared by both; its colours can be set per theme. |
| D11 | The editor is full screen: **the portal sidebar and mobile nav are hidden** in the editor. |

### Defaults chosen by the planner (change here if the owner disagrees)

| # | Default | Why |
|---|---|---|
| P1 | *(Superseded 2026-12-07.)* Fan-facing switcher (apps/ar) lists the platform's **published platform maps**, plus **brand maps the brand marked "Listed"** (`listed = true`). Unlisted brand maps are used only by that brand's portal and embeds. | Stops the fan switcher filling up with brand drafts. |
| P2 | *(Superseded 2026-12-07.)* A brand's layer can link to the brand's **own maps** and to its **platform's maps**. | A brand's layers usually belong on its own maps; platform maps are shared. |
| P3 | *(Superseded 2026-12-07.)* The **"Default" map** (today's Wadzzo 3D style, with no custom map) is always in the switcher. Layers with no links show on it; layers with links don't. | Keeps today's behaviour for everything not linked. |
| P4 | Limits: 20 maps per brand, 50 platform maps per platform, draft document ≤ 2 MB, ≤ 5,000 drawn features per map, 50 versions kept per map (oldest pruned, except the live one). | Keeps the database and page loads small. |
| P5 | No real-time collaboration. One person edits at a time; saves use an optimistic revision number and show a conflict dialog. | Much simpler; good enough for v1. |

Open questions are in [§14](#14-open-questions).

---

## 3. Before you start (agents)

1. Read `AGENTS.md` (Turborepo: read the installed `turbo` docs before touching turbo config).
2. Read `docs/layers/README.md` (pin layers and the layer switcher; this feature extends it).
3. Read `docs/PLATFORMS.md` and `packages/platform/src/scope.ts` (platform scoping rules).
4. Read `apps/ar/docs/map-style.md` (how the Wadzzo 3D styles are built; GL JS ≥ 3.32 is required).
5. Skim these files. They are the integration points:
   - `apps/brand/src/components/map-kit/base-map.tsx`, `map-mode.ts`: every brand portal map; `mapStyleFor()`.
   - `apps/brand/src/features/pins/map-view.tsx`, `pins-page.tsx`: the `/pins` map.
   - `apps/brand/src/features/pins/layers/*`: layer switcher, dialog, `useSelectedLayer`.
   - `apps/brand/src/components/shell/portal-shell.tsx`: sidebar/nav. Hide it for the editor.
   - `apps/ar/src/lib/ar/theme.ts` and `apps/ar/src/components/map/MapCanvas.tsx`: the fan map's style.
   - `apps/ar/src/components/map/LayerSheet.tsx`, `MapLayersSheet.tsx`: the fan layer and map-type sheets.
   - `apps/ar/src/app/(bare)/embed/[id]/page.tsx`, `packages/ar-core/src/embed/config*`: embeds.
   - `apps/brand/src/features/embeds/embed-editor-page.tsx`: the brand's embed editor.
   - `packages/api/src/brand/trpc.ts`, `packages/api/src/brand/access.ts`: `adminProcedure`, `creatorProcedure`, `getPlatformAdmin`.
   - `packages/api/src/brand/routers/maps/root.ts`, `layer.ts`; `packages/api/src/shared/layers.ts`; `packages/api/src/ar/routers/pins.ts` (`list`, `layers`).
   - `packages/api/src/ar/rest/*`: how REST handlers are shared and mounted.
   - `packages/db/prisma/schema.prisma` (`PinLayer`, `MapEmbed`, `Platform`), `packages/db/prisma/sql/2026-11-11-pin-layers.sql` (migration style).
6. Conventions in this repo:
   - **DB migrations are hand-written, idempotent SQL** in `packages/db/prisma/sql/YYYY-MM-DD-name.sql`, applied before deploying code, and mirrored in `schema.prisma`. After applying, `prisma db push` must report no changes.
   - **Dependencies go in the pnpm catalog** (`pnpm-workspace.yaml`) and are referenced as `"catalog:"`. Pin exact, existing versions (`pnpm view <pkg> version`).
   - Tests use **vitest** (`pnpm --filter <pkg> test`). Run `pnpm typecheck`, `pnpm lint` and `pnpm test` before you finish a phase.
   - Errors use `AppError` / `ErrorCodes` from `@wadzzo/errors`.
   - GeoJSON in this feature is **standard `[lng, lat]`**. Don't mix it with the map kit's `[lat, lng]` storage format used for home areas.

---

## 4. Architecture overview

```
┌────────────────────── apps/brand ──────────────────────┐      ┌──────── apps/ar ────────┐
│ /pins  (map switcher + layer switcher + "Edit map")     │      │ fan map: map switcher   │
│ /pins/editor          (map list: mine / platform)       │      │ embed: ?map / embed.mapId│
│ /pins/editor/[mapId]  (full-screen editor, no sidebar)  │      └───────────┬─────────────┘
└───────────┬───────────────────────────┬─────────────────┘                  │
            │ tRPC brand.maps.custom.*  │ GET style.json                      │ GET style.json
            ▼                           ▼                                     ▼
┌──────────── packages/api ────────────────────────────────────────────────────────────────┐
│ brand/routers/maps/custom-map.ts (CRUD, draft, publish, live, versions, templates)       │
│ ar/routers/maps.ts (public: list maps for a platform/brand)                              │
│ ar/rest/map-style.ts (public: published style JSON, cached, CORS = our origins)          │
└───────────┬──────────────────────────────────────────────────────────────────────────────┘
            ▼
┌──────── packages/map-style (NEW, pure, shared by api + brand + ar + later mobile) ────────┐
│ types + zod schema of MapDoc · buildStyle(doc, theme) · validate() · sanitize()          │
│ templates registry · Standard config helpers · layer↔map visibility rule                 │
└───────────┬──────────────────────────────────────────────────────────────────────────────┘
            ▼
      packages/db: CustomMap, CustomMapVersion, PinLayerMap
```

Key idea: **the draft is a `MapDoc`** (our own JSON format). **Publishing runs `buildStyle()`** to
turn it into two ready-to-load Mapbox style JSONs (light and dark), stored on the row. Viewers only
ever load the built JSON from the style endpoint, so they never need the editor code.

---

## 5. Data model

### 5.1 `MapDoc`: the draft document (packages/map-style)

```ts
// packages/map-style/src/doc.ts
import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import type { Feature, Geometry } from "geojson";

export type Theme = "light" | "dark";

export type TemplateId =
  | "wadzzo-3d"          // mapbox://styles/wadzzo/cmuwc16ut00gz01sd6359b3sw (light) / cmuwbonsf00rv01sdcun4fhdu (dark)
  | "standard"           // mapbox://styles/mapbox/standard
  | "standard-satellite" // mapbox://styles/mapbox/standard-satellite
  | "streets"            // mapbox://styles/mapbox/streets-v12
  | "outdoors"           // mapbox://styles/mapbox/outdoors-v12
  | "satellite"          // mapbox://styles/mapbox/satellite-streets-v12
  | "light"              // mapbox://styles/mapbox/light-v11
  | "dark"               // mapbox://styles/mapbox/dark-v11
  | "imported";          // a style JSON the user imported (Advanced)

export type MapDoc = {
  schema: 1;
  template: TemplateId;
  /** Full style per theme. Simple and Advanced mode both edit these. Created from the template. */
  styles: Record<Theme, StyleSpecification>;
  /** Drawn content, shared by both themes. Injected into the styles by buildStyle(). */
  drawings: DrawLayer[];
  /** Opening camera for this map (optional; viewers keep their own position when switching). */
  view?: { center: [number, number]; zoom: number; pitch: number; bearing: number };
};

export type DrawLayer = {
  id: string;               // nanoid; style ids derive from it: `wz-draw-${id}-fill|line|circle|label`
  name: string;
  visible: boolean;
  locked: boolean;
  minzoom?: number;
  maxzoom?: number;
  /** Per-theme style; dark falls back to light for any key that isn't set. */
  style: Record<Theme, DrawStyle>;
  features: Feature<Geometry, DrawProps>[]; // [lng, lat]
};

export type DrawStyle = {
  fillColor?: string; fillOpacity?: number;
  lineColor?: string; lineWidth?: number; lineDash?: number[]; lineOpacity?: number;
  pointColor?: string; pointRadius?: number; pointStrokeColor?: string;
  textColor?: string; textSize?: number; textHaloColor?: string; textHaloWidth?: number;
};

export type DrawProps = {
  id: string;
  label?: string;           // drawn as text (points: next to the point; polygons: at the centre; lines: along the line)
  note?: string;            // shown in a popup when tapped (fan map + embed)
  /** Per-feature override of DrawStyle keys (Advanced). */
  style?: Partial<DrawStyle>;
};
```

- A **Zod schema** (`mapDocSchema`) mirrors this. Use it on every API input. Validate `styles.*`
  with `@mapbox/mapbox-gl-style-spec`'s `validate` (see §5.4).
- `buildStyle(doc, theme): StyleSpecification` is a **pure** function. It deep-clones
  `doc.styles[theme]` and appends a GeoJSON source per visible draw layer (`wz-draw-${id}`), plus
  its fill/line/circle/symbol layers. On Mapbox Standard (the style has `imports`), the drawn layers
  get `slot: "top"`, so they sit above the base map but under our pins (pins are DOM markers or
  layers added at runtime above everything). Keep feature properties for popups.
- Ids starting with `wz-draw-` and `wz-pin` are **reserved**. Advanced mode must not let users
  create layers or sources with those prefixes.

### 5.2 Database (packages/db)

Add to `schema.prisma` and write `packages/db/prisma/sql/<date>-custom-maps.sql` (additive, idempotent, in the style of `2026-11-11-pin-layers.sql`):

```prisma
/// A custom map made in the map editor (docs/map-editor).
model CustomMap {
    id         String   @id @default(cuid())
    platformId String
    platform   Platform @relation(fields: [platformId], references: [id])
    /// Owner brand. Null = a platform map (made and managed by the platform's admins).
    creatorId  String?
    creator    Creator? @relation(fields: [creatorId], references: [id], onDelete: Cascade)

    name        String
    description String?
    template    String          // TemplateId
    /// Shown in the fan app's map switcher (platform maps are always listed once published).
    listed      Boolean @default(false)

    // ── draft ──
    draft          Json          // MapDoc
    draftRev       Int      @default(0)   // optimistic concurrency, +1 on each save
    draftUpdatedAt DateTime @default(now())
    draftUpdatedBy String?

    // ── published ──
    /// { light: StyleSpecification, dark: StyleSpecification, view?: ... } = buildStyle() output
    published        Json?
    publishedVersion Int       @default(0)
    publishedAt      DateTime?
    publishedBy      String?
    /// The owner's default map. At most one live map per owner (partial unique index in SQL).
    isLive           Boolean   @default(false)

    thumbnailUrl String?

    createdAt DateTime @default(now())
    updatedAt DateTime @updatedAt

    versions  CustomMapVersion[]
    layers    PinLayerMap[]
    embeds    MapEmbed[]

    @@index([platformId])
    @@index([creatorId])
}

/// One published version of a CustomMap (rollback / history).
model CustomMapVersion {
    id          String    @id @default(cuid())
    mapId       String
    map         CustomMap @relation(fields: [mapId], references: [id], onDelete: Cascade)
    version     Int
    doc         Json      // the MapDoc that was published
    built       Json      // what buildStyle produced
    note        String?
    publishedBy String
    createdAt   DateTime  @default(now())

    @@unique([mapId, version])
}

/// Which maps a pin layer shows on (docs/map-editor D6). No rows = all maps.
model PinLayerMap {
    layerId String
    layer   PinLayer  @relation(fields: [layerId], references: [id], onDelete: Cascade)
    mapId   String
    map     CustomMap @relation(fields: [mapId], references: [id], onDelete: Cascade)

    @@id([layerId, mapId])
    @@index([mapId])
}
```

Also:
- `PinLayer` gets `maps PinLayerMap[]`; `Platform` gets `customMaps CustomMap[]`; `Creator` gets `customMaps CustomMap[]`.
- `MapEmbed` gets `mapId String?` (`ON DELETE SET NULL`). Null means the owner's live map, or Default if none.
- SQL only (Prisma can't express it), one live map per owner:
  ```sql
  CREATE UNIQUE INDEX IF NOT EXISTS "CustomMap_one_live_per_owner"
    ON "CustomMap" ("platformId", COALESCE("creatorId", '')) WHERE "isLive";
  ```
- Deleting a map: `PinLayerMap` rows cascade. If a layer loses its last link, it becomes "All maps"
  again. **Show this in the delete confirmation** ("3 layers will show on all maps").

### 5.3 Permissions

| Action | Brand (approved creator, `brandWorksOnPlatform`) | Platform admin | Root (Wadzzo) admin |
|---|---|---|---|
| List / view drafts | own maps | all maps on own platform | all maps, all platforms (filter by platform) |
| Create | own maps (limit 20) | platform maps (limit 50), and maps for a brand on their platform | same, any platform |
| Edit draft, publish, set live, revert, delete | own maps | any map on own platform | any |
| Advanced mode | if turned on in editor settings | yes | yes |
| Link layer → map | own layers → own maps + own platform's maps | any layer on platform → any map on platform | any |
| View published style JSON | public (style endpoint); only for active platforms | | |

Put the rules in one helper, `packages/api/src/brand/lib/custom-map-access.ts`:
`loadMapForEdit(ctx, id)` returns the map or throws `RESOURCE_NOT_FOUND` (don't reveal that a map
exists). Use `getPlatformAdmin()` from `access.ts` and `assertInPlatformScope()`. Write every
admin-made change to another owner's map (publish, live, delete) to the audit log
(`packages/platform/src/audit.ts`).

### 5.4 Validation and safety (`packages/map-style/src/sanitize.ts`)

- `validate(style)`: `@mapbox/mapbox-gl-style-spec` `validate` (or `validateMapboxApiSupported`).
  Errors are returned as a list `{ path, message }`. Drafts may contain errors; **publishing is
  blocked while there are errors.**
- `sanitize(doc)`: run on every save and publish, on the server:
  - Allowed source/sprite/glyph URL hosts: `mapbox://…`, `https://api.mapbox.com`,
    `https://*.tiles.mapbox.com`, and our own asset/CDN host (`packages/storage`; read its config
    for the host). Anything else is rejected. This stops embeds from loading tracking URLs.
  - Strip `metadata` keys larger than 10 KB. Enforce the P4 limits (2 MB JSON, 5,000 features).
  - Reserved id prefixes (`wz-draw-`, `wz-pin`) only in `drawings`, never in `styles.*.layers`.
- **Where the size check runs:** in the tRPC input (fast fail) **and** in the SQL-backed procedure
  (after `JSON.stringify`).

---

## 6. API

### 6.1 Brand: `packages/api/src/brand/routers/maps/custom-map.ts` → `maps.custom`

Register it in `maps/root.ts` as `custom: customMapRouter`. Each procedure checks access through
`custom-map-access.ts`. Base it on `protectedProcedure`, then resolve brand or admin role (an admin
may also be a brand).

| Procedure | Input | Output / notes |
|---|---|---|
| `templates` | – | `[{ id, name, preview, standard: boolean }]` |
| `list` | `{ owner?: "mine" \| "platform" \| { creatorId }, platformId? }` | rows without `draft` / `published` (id, name, owner, template, isLive, listed, publishedVersion, publishedAt, draftUpdatedAt, thumbnailUrl, hasUnpublishedChanges) |
| `get` | `{ id }` | full row incl. `draft`, `draftRev` |
| `create` | `{ name, template, owner: "me" \| "platform" \| { creatorId }, fromMapId? }` | Builds the initial `MapDoc` from the template (§6.3), or copies `fromMapId` (duplicate). |
| `rename` | `{ id, name, description?, listed? }` | |
| `saveDraft` | `{ id, rev, doc }` | `{ rev }`. `CONFLICT` if `rev ≠ draftRev`, and the client shows a dialog: reload or overwrite (`force: true`). Runs `sanitize`. |
| `validate` | `{ id }` | `{ errors: [{ theme, path, message }] }` (server-side check before publish) |
| `publish` | `{ id, note? }` | Validates, builds, then in one transaction writes `published`, `publishedVersion+1`, creates a `CustomMapVersion`, prunes old versions (P4). Optional `thumbnail` upload is done by the client first via the existing S3 router, and its URL is passed here. |
| `setLive` | `{ id }` (or `{ ownerKey, id: null }` to go back to Default) | Transaction: unset the old live map, set the new one. Must be published. |
| `unpublish` | `{ id }` | Clears `published`, `isLive=false`. Embeds using it fall back to live/Default. |
| `versions` | `{ id }` | list `{ version, note, publishedBy, createdAt }` |
| `revert` | `{ id, version }` | Copies that version's `doc` into `draft` (doesn't publish). |
| `delete` | `{ id }` | Returns `affectedLayers` count first via `deletePreview`. |
| `deletePreview` | `{ id }` | `{ affectedLayers, affectedEmbeds, isLive }` |

Layer router (`maps/layer.ts`): `create` / `update` take `mapIds?: string[]` (empty = All maps);
`list` returns `mapIds`. Validate each id with access rule P2.

### 6.2 Public: apps/ar

- `packages/api/src/ar/routers/maps.ts` → `maps.list({ creatorId? })`: published maps viewers may
  switch to on this deployment's platform: `[{ id, name, owner: { kind, name, logo }, isLive, publishedVersion, thumbnailUrl }]`.
  Without `creatorId`: platform maps + listed brand maps (P1). With `creatorId` (embeds): that
  brand's published maps + platform maps.
- `packages/api/src/ar/rest/map-style.ts` → mounted at `apps/ar/src/app/api/maps/[id]/style/[theme]/route.ts`
  **and** `apps/brand/src/app/api/maps/[id]/style/[theme]/route.ts` (same handler, so each app
  loads it from its own origin):
  - `GET` → `published[theme]` as JSON. 404 if not published or the platform isn't active.
  - Clients add `?v=<publishedVersion>`. Response: `Cache-Control: public, max-age=31536000, immutable`
    when `v` matches, otherwise `public, max-age=60, s-maxage=60`. `ETag` = `"<id>-<version>-<theme>"`.
  - CORS: our platform origins only (use `packages/api/src/shared/cors.ts`).
- `pins.list` / `pins.layers` (ar router) take an optional **`map?: string`** (map id, or `"default"`).
  Apply `layerMapWhere(map)`: regular pins always; layer pins only if the layer has no `PinLayerMap`
  rows **or** has a row for `map`. **Backward compatibility:** when `map` is missing (old mobile
  builds), keep today's behaviour exactly: no map filtering. Add a test for this.
- Trails: same rule through `Trail.layer` (trails are in a layer as a whole).

### 6.3 Templates

`packages/map-style/src/templates.ts` holds the `TemplateId` → style URL(s) map (light + dark). The
server procedure `templates`/`create` fetches the real style JSON from the Mapbox Styles API:
`GET https://api.mapbox.com/styles/v1/{owner}/{styleId}?access_token=${MAPBOX_TOKEN}` (server env
`MAPBOX_TOKEN` already exists; check `packages/api/src/env.ts`). It caches the result in memory
(and optionally Redis/jobs cache) for 1 hour. The JSON is stored in the new map's `draft.styles`.
For one-theme templates (streets, outdoors, satellite), use the same style for both themes; for
light/dark, use `light-v11`/`dark-v11`; for `wadzzo-3d`, use the two Wadzzo styles.

Mapbox Standard styles are mostly **imports + config**. Their inner layers can't be edited; only
config properties, plus the user's own layers in slots. The Standard style JSON includes a
**`schema`** object listing every config option (type, default, values). Simple mode is
**generated from that schema** (§8.3), so new Standard options appear without code changes.

---

## 7. Viewer integration (non-editor)

> Superseded 2026-12-07 by layer designs (`docs/layers/README.md`). Kept for history.

### 7.1 Brand portal `/pins`

- New store `apps/brand/src/features/maps/active-map.ts`: `useActiveMap()` → `{ id: string | "default", set }`.
  Saved per device (use the `storedChoice` pattern in `map-kit/map-mode.ts`). On load it falls back
  to the brand's live map, then to `"default"`, if the saved id no longer exists or is unpublished.
- New `MapSwitcher` (`apps/brand/src/features/maps/map-switcher.tsx`) on the `/pins` toolbar, next
  to the layer switcher:
  - Groups: **Default**, **My maps** (published), **Platform maps**. The live map has a badge.
    Unpublished maps are greyed out with an "Edit" link.
  - Footer actions: **Edit this map** (→ `/pins/editor/[id]`), **New map**, **Manage maps** (→ `/pins/editor`).
- An **Edit map** button (pencil icon) on the map toolbar opens the active map in the editor. On
  "Default", it offers to "Create a map from Default" (template `wadzzo-3d`).
- `BaseMap` (`components/map-kit/base-map.tsx`) gets an optional `customMap?: { id, version }` prop.
  When set, `mapStyle` = `/api/maps/${id}/style/${theme}?v=${version}`, and the **map-type (base)
  picker and terrain are hidden or disabled** (the custom map decides the look). 2D/3D still
  controls pitch.
- The layer switcher filters the list to layers visible on the active map (D6). A hidden-but-selected
  layer is reset to No layer (with a toast). The layer dialog gets a **"Show on maps"** field: All
  maps (default) or pick maps (multi-select).
- Admin › All maps (`/admin/maps`, acting as a brand): same switcher, listing that brand's maps.

### 7.2 Fan web (apps/ar)

- `MapCanvas.tsx` uses the active map's style URL (like 7.1), defaulting to the platform's live map.
- `MapLayersSheet.tsx` (map type sheet) gets a **Maps** section at the top: Default + `maps.list`.
  Picking a custom map hides the map-type choices (same as the brand portal).
- `pins.list` / `pins.layers` calls pass `map`. `LayerSheet` shows only the layers for that map.
- Drawn content: tapping a drawn feature that has a `note` or `label` opens a small popup (use
  `map.queryRenderedFeatures` on the `wz-draw-*` layers).
- The AR camera view uses the same `map` filter for pins (the same choice as the map, like layers do).

### 7.3 Embeds

- `MapEmbed.mapId` (nullable). The brand embed editor (`features/embeds/embed-editor-page.tsx`)
  gets a **Map** select: "Brand's live map" (null) or a specific published map.
- `normalizeConfig` / `EmbedConfig` (ar-core) carry `mapId`. Preview mode (`/embed/preview?c=…`)
  accepts it too. `/embed/[id]` resolves the style URL server-side and passes it to `EmbedClient`.
- `?map=<id>` query param override is **not** allowed (embeds must show what the brand set).

### 7.4 Mobile (later; D5)

Nothing in v1. Later: `GET /api/maps/[id]/style/[theme]` → `@rnmapbox` `styleJSON`, plus pass
`map` to `pins.list`. The API is designed so this needs no server change.

---

## 8. The editor

### 8.1 Routes and the full-screen shell

- `/pins/editor`: **Maps** page (inside the normal portal shell): cards with thumbnail, name,
  status (Draft / Published vN / **Live**), "unpublished changes" dot, actions (Edit, Duplicate,
  Set live, Rename, Listed toggle, Delete). Tabs: **My maps**, **Platform maps** (admins only; root
  admins also get a platform filter). Button: **New map** → dialog: name + template gallery.
- `/pins/editor/[mapId]`: **the editor, full screen.** In `portal-shell.tsx` add
  `const isEditorRoute = /^\/pins\/editor\/[^/]+/.test(pathname)` and render `children` without the
  sidebar, mobile nav or header, but **keep the gates** (auth/approval) the shell applies. Page
  container: `h-dvh w-dvw overflow-hidden`.
- `apps/brand/src/app/(portal)/pins/editor/page.tsx` and `.../[mapId]/page.tsx` stay thin. They
  import from `apps/brand/src/features/map-editor/`.
- Leaving with unsaved changes (or a save still in progress): `beforeunload` plus an in-app confirm
  on Exit.
- **Small screens:** the editor needs ≥ 1024 px for full use. Below that, show a read-only preview
  with a "Use a bigger screen to edit" note, plus Publish/Set live buttons. (Drawing on phones is
  out of scope for v1.)

### 8.2 Layout

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ ← Exit │ Map name ▾ │ Simple | Advanced │ ☀ Light | ☾ Dark │ ↶ ↷ │ Saved · 2s │ Preview │ Publish ▾ │
├──────────────┬───────────────────────────────────────────────────────┬───────────────┤
│ LEFT PANEL   │                                                       │ RIGHT PANEL   │
│ tabs:        │                     MAP CANVAS                        │ Properties of │
│ • Style      │                                                       │ the selection │
│ • Layers     │   ┌─ toolbar (floating, top-centre) ─────────────┐    │ (or map       │
│ • Draw       │   │ ✥ select  ● point  ╱ line  ▭ area  ◯ circle │    │ settings when │
│ • Sources*   │   │ ✎ freehand  T text  ⌫ delete  ⧉ duplicate   │    │ nothing is    │
│ • Settings*  │   └──────────────────────────────────────────────┘    │ selected)     │
│ (*Advanced)  │                                                       │               │
│              │  bottom-right: zoom · pitch · bearing · 2D/3D ·       │               │
│              │  inspect 🔍 · debug ⚙* · colour-blind 👁               │               │
├──────────────┴───────────────────────────────────────────────────────┴───────────────┤
│ status bar: z 14.2 · 23.81, 90.41 · 3 errors ⚠ (click → errors panel) · template   │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

Both panels can be resized (`react-resizable-panels`, or CSS) and collapsed (`[` and `]`).
**Publish ▾** menu: Publish, Publish & set live, Set live, Version history, Export, Import*.
**Preview** toggles a side-by-side or swipe compare of draft vs. published (two maps with synced
cameras; `mapbox-gl-compare` or our own sync).

### 8.3 Simple mode

Left panel → **Style** tab, generated from the active theme's style:

- **Standard-based templates** (style has `imports`): read `style.imports[i].data.schema` (or the
  fetched Standard schema) and build a form. Each option becomes a control by type: `color` →
  colour picker, `boolean` → switch, `enum`/`values` → segmented or select, `number` with min/max →
  slider. Changes write `style.imports[i].config[key]`. Live update: `map.setConfigProperty(importId, key, value)`.
  Group the options into friendly sections using a curated table in
  `packages/map-style/src/standard-groups.ts`:
  - **Light**: `lightPreset` (day / dawn / dusk / night).
  - **Colours**: `theme` (default / faded / monochrome / custom), `colorWater`, `colorGreenspace`,
    `colorRoads`, `colorMotorways`, `colorTrunks`, `colorPlaceLabels`, `colorRoadLabels`,
    `colorPointOfInterestLabels`, `colorAdminBoundaries`, …
  - **Labels**: `showPlaceLabels`, `showRoadLabels`, `showPointOfInterestLabels`,
    `showTransitLabels`, `densityPointOfInterestLabels`, `font`.
  - **3D**: `show3dObjects`, `show3dBuildings`, `show3dTrees`, `show3dLandmarks`, `show3dFacades`.
  - **Roads & places**: `showPedestrianRoads`, `showAdminBoundaries`, `showLandmarkIcons`.
  - Anything in the schema but not in the table goes to **More**. **Verify the option names
    against the installed mapbox-gl 3.32 Standard schema**; the list above is a guide, not a contract.
  - **Wadzzo 3D buildings** (`wadzzo-walls`, `wadzzo-roofs` layers): a "Buildings" section with
    wall colour, roof colour, height multiplier and opacity (edits those layers' paint).
- **Classic templates** (streets, outdoors, light, dark, satellite): a curated **group table**
  (`packages/map-style/src/classic-groups.ts`) maps friendly groups → layer id patterns + paint
  props: Water, Land, Parks, Roads (major/minor), Buildings, Boundaries, Labels (place/road/POI),
  Transit. Each group gets **Visible** + **Colour** (+ **Width** for roads, **Size** for labels).
  Setting a group colour sets the main colour paint prop on every matching layer. Use the style's
  `metadata["mapbox:group"]` when it's there.
- **Drawn content** (Draw tab, both modes): see §8.5.
- **Map settings** (right panel when nothing is selected): name, description, listed, opening view
  ("Use current view"), thumbnail ("Capture").

### 8.4 Advanced mode (Maputnik parity)

Turned on by the **Simple | Advanced** toggle (saved per user in localStorage). Each item below has
an acceptance check in Phase 7.

| Feature | Implementation notes |
|---|---|
| **Layer list**: every layer in `styles[theme].layers`, grouped by `metadata["mapbox:group"]` or source; search; show/hide (`layout.visibility`); reorder by drag; add (pick type + source + source-layer); duplicate; delete; rename id | `@dnd-kit/sortable`. Standard's imported layers show as one read-only "Basemap (Mapbox Standard)" row with a link to the config form. |
| **Property editor for every layer type** (background, fill, line, symbol, circle, heatmap, fill-extrusion, raster, raster-particle, hillshade, sky, model, clip, slot) | **Generated** from `styleSpec.latest` (`paint_<type>`, `layout_<type>`). Control by spec `type`: color, number (min/max/units), enum, boolean, string, array, padding, formatted, resolvedImage, variableAnchorOffsetCollection. Show the default greyed out; "Reset" removes the key. Docs tooltip from `doc`. |
| **Zoom / data expressions** | Per property: "Static" / "Zoom" (interpolate linear/exponential/step stops table) / "Data" (match / case / interpolate on a feature property) / "Expression" (raw JSON in CodeMirror). Allowed kinds come from `expression.interpolated` and `property-type` (`data-driven`, `data-constant`, …). Borrow Maputnik's ZoomProperty/DataProperty UX. |
| **Filter editor** | Visual builder (all/any, `==`, `!=`, `<`, `in`, `has`, …) over `["get", key]`; switch to raw expression. Suggest keys and values from features currently on screen (`querySourceFeatures`). |
| **Layer settings** | id, type, source, source-layer (list from TileJSON `vector_layers`), minzoom, maxzoom, slot (Standard), metadata (raw JSON). |
| **Sources panel** | List / add / edit / remove: vector (url or tiles), raster, raster-dem, geojson (url or **upload** → stored in our S3, max 5 MB), image. URL allowlist (§5.4). Shows TileJSON info. |
| **Style settings** | name, center, zoom, bearing, pitch, sprite, glyphs, light/lights, terrain, fog, projection, transition, `imports` (add/remove/config). |
| **JSON editor** | Whole style and per-layer, CodeMirror 6 + JSON lint + style-spec validation markers; applies on valid JSON. |
| **Validation panel** | `validate()` results, click → select layer/property. Publish blocked while errors exist. |
| **Inspect mode** | Hover/click → `queryRenderedFeatures` popup: layer id, source, source-layer, geometry type, properties (Maputnik inspect). |
| **Debug** | `showTileBoundaries`, `showCollisionBoxes`, `showOverdrawInspector`, `showPadding`, FPS. |
| **Colour-blind preview** | SVG filters (protanopia, deuteranopia, tritanopia, achromatopsia) on the map container. |
| **Import / export** | Export: `MapDoc` JSON, built style JSON (per theme). Import: style JSON file or URL (allowlisted) → new map with template `imported` (validated and sanitized), or replace the current theme. |
| **Undo/redo, shortcuts** | Shared with Simple mode (§8.6). |

**Code from Maputnik:** Maputnik is MIT licensed (check its LICENSE when copying). Copy only small,
self-contained pieces (e.g. expression/stop editors) into
`apps/brand/src/features/map-editor/advanced/vendor/maputnik/`, keep the licence header, and list
them in `apps/brand/src/features/map-editor/THIRD_PARTY.md`. Rewrite UI in our `@wadzzo/ui`
components; don't bring in Maputnik's CSS.

### 8.5 Drawing (both modes)

- **terra-draw** + **terra-draw-mapbox-gl-adapter** (check versions that support mapbox-gl 3.x).
  Modes: select (move, vertex edit, rotate, scale), point, linestring, polygon, rectangle, circle,
  freehand, and **text** (a point with `label`, drawn as text only).
- **Draw tab:** list of draw layers (add, rename, show/hide, lock, reorder, delete), each with its
  features (select → fly to). New drawings go into the selected draw layer (or a new "Drawing 1").
- While editing, terra-draw renders the **selected draw layer** (editable). All other draw layers
  render through `buildStyle` (what viewers see). Sync terra-draw → `MapDoc` on `finish`/`change`
  (debounced), never on every mouse move.
- **Right panel for a selected feature:** label, note, per-feature style override; for the draw
  layer: `DrawStyle` for the current theme (with "same as light" for dark), min/max zoom.
- Helpers (turf): area/length readout, simplify, snap to other features (terra-draw snapping),
  measure tool.
- **Import GeoJSON / KML / GPX** into a draw layer (`@tmcw/togeojson` for KML/GPX). Check the
  5,000-feature limit.

### 8.6 Editor state, undo, autosave

- `apps/brand/src/features/map-editor/state/editor-store.ts`: zustand + immer:
  ```ts
  { mapId, doc: MapDoc, rev, theme: Theme, mode: "simple"|"advanced",
    selection: { kind: "layer"|"drawLayer"|"feature"|"source"|null, id?: string, featureId?: string },
    tool: DrawTool, past: Patch[][], future: Patch[][], dirty, saveState: "idle"|"saving"|"saved"|"error"|"conflict",
    errors: ValidationError[] }
  ```
  Every change goes through `apply(recipe, { coalesceKey? })`, which uses immer `produceWithPatches`.
  Changes with the same `coalesceKey` within 500 ms are merged into one undo step (slider drags,
  colour drags). History is capped at 200 steps.
- **Map sync (`useStyleSync`):** on doc/theme change, `map.setStyle(buildStyle(doc, theme), { diff: true })`.
  For hot paths (slider/colour drags), first call `setPaintProperty` / `setLayoutProperty` /
  `setConfigProperty` directly, then let the diff catch up (throttled with rAF). Check that `diff`
  works with `imports` in GL 3.32. If a change to `imports` forces a full reload, keep the camera.
- **Autosave:** 1.5 s after the last change → `saveDraft({ id, rev, doc })`. Show
  "Saving… / Saved · 2s ago / Offline, will retry". If the save is a conflict, show a dialog. Also
  keep a crash copy in IndexedDB (`idb-keyval`), restored on reopen if it's newer than the server.
- **Shortcuts:** ⌘Z / ⌘⇧Z, ⌘S (save now), ⌘D duplicate, Delete/Backspace, Esc (deselect / select
  tool), V select, P point, L line, A area, C circle, T text, I inspect, `[` / `]` panels,
  ⌘/ shortcut help.

### 8.7 Publish flow

1. Click **Publish**. The client runs `validate`. If there are errors, the errors panel opens and
   publishing stops.
2. Dialog: "What changed?" note, **Set as live** checkbox, thumbnail preview (captured from the
   canvas; the editor map uses `preserveDrawingBuffer: true`), upload through the existing S3 router.
3. `publish` (then `setLive` if ticked). Toast: "Published v7", with a link to view it on `/pins`.
4. All viewers get the new version on their next load (versioned URL); the brand portal
   invalidates `maps.custom.list`.

---

## 9. Packages to add (pnpm catalog)

Check each one's latest stable version and its compatibility with mapbox-gl 3.32 before adding.
Prefer versions released at least two weeks ago.

| Package | Used by | Why |
|---|---|---|
| `@mapbox/mapbox-gl-style-spec` | map-style, brand | Types, `validate`, `latest` reference (generated property editors). Pick the version that matches mapbox-gl 3.32. |
| `terra-draw`, `terra-draw-mapbox-gl-adapter` | brand | Drawing and editing |
| `immer` | brand | Undo/redo patches |
| `@dnd-kit/core`, `@dnd-kit/sortable` | brand | Reordering layers |
| `react-colorful` | brand (or `@wadzzo/ui` if it already has a picker) | Colour picker with alpha |
| `@uiw/react-codemirror`, `@codemirror/lang-json`, `@codemirror/lint` | brand (lazy-loaded) | JSON editor (lighter than Monaco) |
| `@turf/area`, `@turf/length`, `@turf/simplify`, `@turf/centroid` (check `packages/geo` first) | brand, map-style | Measurements |
| `@tmcw/togeojson` | brand | KML/GPX import |
| `idb-keyval` | brand | Crash copy of the draft |
| `react-resizable-panels` (if not already present) | brand | Resizable panels |
| `nanoid` (if not already present) | map-style | Ids |

Load the editor code only on the editor route (`next/dynamic` with `ssr: false`), so `/pins` and
the fan app don't grow.

---

## 10. File layout (new)

```
packages/map-style/                      # NEW workspace package "@wadzzo/map-style"
  package.json, tsconfig.json, eslint.config.mjs, vitest.config.mts   (copy from packages/geo)
  src/index.ts
  src/doc.ts                 # types (§5.1)
  src/schema.ts              # zod mapDocSchema
  src/build.ts               # buildStyle(doc, theme)
  src/validate.ts            # style-spec validation → {path,message}[]
  src/sanitize.ts            # allowlist, limits, reserved ids
  src/templates.ts           # TemplateId → style URLs, names
  src/standard-groups.ts     # Simple-mode grouping of Standard config options
  src/classic-groups.ts      # Simple-mode groups for classic styles
  src/visibility.ts          # layerVisibleOnMap(layerMapIds, activeMapId) — D6/P3 rule
  src/__tests__/*.test.ts

packages/db/prisma/sql/<date>-custom-maps.sql
packages/schemas/src/custom-map.ts      # tRPC input schemas (re-export mapDocSchema)

packages/api/src/brand/lib/custom-map-access.ts
packages/api/src/brand/lib/mapbox-styles.ts      # fetch + cache template JSON
packages/api/src/brand/routers/maps/custom-map.ts
packages/api/src/ar/routers/maps.ts
packages/api/src/ar/rest/map-style.ts
packages/api/src/shared/layers.ts               # + layerMapWhere(map)
packages/api/src/__tests__/custom-maps.test.ts

apps/brand/src/app/(portal)/pins/editor/page.tsx
apps/brand/src/app/(portal)/pins/editor/[mapId]/page.tsx
apps/brand/src/app/api/maps/[id]/style/[theme]/route.ts
apps/brand/src/features/maps/                   # viewer-side: switcher, active-map store, maps list page
apps/brand/src/features/map-editor/
  editor-page.tsx            # loads map, dynamic-imports the editor
  editor.tsx                 # layout
  top-bar.tsx, status-bar.tsx, publish-dialog.tsx, versions-sheet.tsx, compare-view.tsx
  state/editor-store.ts, state/use-style-sync.ts, state/autosave.ts, state/shortcuts.ts
  simple/style-panel.tsx, simple/standard-form.tsx, simple/classic-groups-form.tsx, simple/buildings.tsx
  draw/draw-panel.tsx, draw/terra.ts, draw/feature-props.tsx, draw/import.ts
  advanced/layers-panel.tsx, advanced/layer-editor.tsx, advanced/property-field.tsx,
  advanced/expression-editor.tsx, advanced/filter-editor.tsx, advanced/sources-panel.tsx,
  advanced/style-settings.tsx, advanced/json-editor.tsx, advanced/inspect.tsx, advanced/debug.tsx,
  advanced/colorblind.tsx, advanced/vendor/maputnik/*
  THIRD_PARTY.md

apps/ar/src/app/api/maps/[id]/style/[theme]/route.ts
apps/ar/src/lib/ar/active-map.ts
```

---

## 11. Testing

- **packages/map-style:** `buildStyle` (drawn layers injected, slot on Standard, per-theme
  fallback, hidden layers skipped, ids prefixed), `sanitize` (bad host rejected, size limits,
  reserved ids), `visibility` (D6 + P3 truth table), schema round-trip.
- **packages/api:** permissions matrix (§5.3) for each procedure: brand own vs. other brand, admin
  of same vs. other platform, root admin. Also: live uniqueness under concurrent `setLive`,
  `saveDraft` conflict, publish blocked on errors, version pruning keeps live, delete cascades links,
  `pins.list` without `map` is unchanged (mobile contract), with `map` filters correctly.
- **apps/brand:** store tests (undo coalescing, patches), property-field generation snapshot for
  each layer type. e2e (`test:e2e`): create map → change colour → draw polygon → publish → set live
  → `/pins` shows it → layer linked to the map hides on Default.
- **Manual QA list** (do it on both platforms' brand URLs): light/dark, 2D/3D, Standard and classic
  templates, embed with a fixed map, fan map switcher, old mobile build still lists pins.

---

## 12. Rollout

1. Apply the SQL migration (prod: by hand with `psql`, see the pin-layers migration header).
2. Deploy the API + viewer changes (behaviour stays the same while no map exists).
3. The editor ships on for every brand (no feature flag, owner decision 2026-11-28), so the
   migration (step 1) must be applied before the deploy that carries it.
4. In the Mapbox account dashboard, **limit the public token's URLs** to the Wadzzo and Clinton
   web/brand origins (D4: "only our platforms can use the maps"). The style endpoint only answers
   for active platforms, and its CORS is limited to our origins.
5. Update docs: `docs/layers/README.md` (Show on maps), `docs/ARCHITECTURE.md` (new package),
   `apps/ar/docs/map-style.md` (custom maps vs. Studio styles).

---

## 13. Phases

Each phase is shippable on its own. Check items off as they're done. **Acceptance** = what to
verify before moving on.

### Phase 1: Foundations (data, package, API, style endpoint)
- [x] Create `packages/map-style` (types, zod schema, `buildStyle`, `validate`, `sanitize`, `templates`, `visibility`) + tests
- [x] SQL migration + `schema.prisma` (`CustomMap`, `CustomMapVersion`, `PinLayerMap`, `MapEmbed.mapId`, partial unique index)
- [x] `custom-map-access.ts`, `mapbox-styles.ts` (template fetch + cache)
- [x] `maps.custom` router: `templates, list, get, create, rename, saveDraft, validate, publish, setLive, unpublish, versions, revert, deletePreview, delete`
- [x] `ar` `maps.list` + shared REST `map-style` handler mounted in both apps
- [x] API tests (permissions matrix, live uniqueness, conflict, pruning)

**Acceptance:** a map can be created, saved, published and set live through tRPC calls in tests;
`GET /api/maps/:id/style/light?v=1` returns a valid style that mapbox-gl loads; typecheck, lint and
test all pass.

### Phase 2: Editor shell + maps list + publish
- [x] `/pins/editor` maps page (list, new-map dialog with template gallery, duplicate, rename, delete with preview, set live)
- [x] Full-screen editor route; hide the sidebar in `portal-shell.tsx` (keep gates)
- [x] Editor layout (top bar, empty left/right panels, status bar), map canvas with draft style, light/dark toggle
- [x] Editor store + undo/redo + autosave + conflict dialog + IndexedDB crash copy + leave guard
- [x] Publish dialog (validate, note, set live, thumbnail), versions sheet (revert), compare view
- [x] ~~Feature flag~~ (removed 2026-11-28: the editor is always on)

**Acceptance:** open a map, switch theme, publish v1, set live, revert, all with no sidebar showing.

### Phase 3: Simple mode
- [x] Standard schema-driven form + `standard-groups.ts` (verify option names against GL 3.32)
- [x] Wadzzo buildings section
- [x] Classic group form + `classic-groups.ts`
- [x] Map settings panel (name, description, listed, opening view, thumbnail)
- [x] Live updates via `setConfigProperty`/`setPaintProperty` + diff sync

**Acceptance:** a brand can make a "night, monochrome, no POI labels" map and a "pink water"
streets map without touching JSON; undo works on every control.

### Phase 4: Drawing
- [x] terra-draw integration (all modes incl. text), draw layers panel, feature props panel
- [x] Per-theme draw styles, min/max zoom, measure, snapping
- [x] GeoJSON/KML/GPX import, limits enforced
- [x] Drawn features render via `buildStyle` for viewers; popups for `note`

**Acceptance:** draw a zone, a route and a label; publish; they show on `/pins` in both themes and
are tappable.

### Phase 5: Layer ↔ map links + switchers in the brand portal
- [x] Layer API `mapIds`; "Show on maps" field in the layer dialog
- [x] `useActiveMap` store, `MapSwitcher`, **Edit map** button on `/pins`
- [x] `BaseMap` `customMap` prop (hide map-type picker and terrain when set)
- [x] Layer switcher filters by active map; Admin › All maps support
- [x] `layerMapWhere` in the brand map queries

**Acceptance:** a layer linked to map A shows only when A is active and the layer is on; unlinked
layers show everywhere; regular pins always show.

### Phase 6: Fan web + embeds
- [x] `pins.list` / `pins.layers` / trails accept `map` (missing → unchanged behaviour; tested)
- [x] apps/ar `MapCanvas` + Maps section in `MapLayersSheet` + `LayerSheet` filtering + AR camera filter
- [x] Embed: `MapEmbed.mapId`, embed editor map select, `EmbedConfig.mapId`, `/embed/[id]` style
- [x] Mapbox token URL restriction (ops task: tell the owner)

**Acceptance:** the fan map opens on the platform's live map, the switcher lists platform + listed
brand maps, an embed shows its chosen map, and an old mobile build behaves as before.

### Phase 7: Advanced mode (Maputnik parity)
- [x] ~~Mode toggle + permission~~ (superseded: the Studio-style editor has no separate mode; every
      tool is open to whoever may edit the map, checked by `canEdit` on the server)
- [x] Layers panel (group, search, reorder, add, duplicate, delete, visibility)
- [x] Generated property editor for all layer types (from `styleSpec.latest`)
- [x] Zoom / data / raw expression editors
- [x] Filter editor (visual + raw)
- [x] Layer settings (source, source-layer, zooms, slot, metadata)
- [x] Sources panel (incl. GeoJSON upload to S3, allowlist): sidebar **Data** tab
- [x] Style settings (sprite, glyphs, light, terrain, fog, projection, imports): Global tab
- [x] JSON editor (whole style + per layer) with validation markers
- [x] Validation panel, inspect mode, debug toggles, colour-blind preview
- [x] Import/export; no Maputnik code was copied (everything is written here, using only
      `@mapbox/mapbox-gl-style-spec`), so no THIRD_PARTY.md is needed

**Acceptance:** everything in the §8.4 table can be done in the UI; an imported Maputnik/Mapbox
style JSON round-trips (import → export) without losing data.

### Phase 8: Polish and docs
- [x] Empty states, loading skeletons, error toasts, keyboard help sheet, onboarding tour (first open)
- [x] Performance: editor bundle lazy-loaded; `/pins` bundle size unchanged (±5 KB); style endpoint cached
- [x] Docs updates (§12.5); final QA list (§11): see the 2026-11-29 Phase 7/8 log entry for what
      was checked and what still needs a person

---

## 14. Open questions

Ask the product owner. Until they answer, use the default shown.

1. **Fan switcher contents:** platform maps + *listed* brand maps (P1)? Or platform maps only?
2. **Brand maps on the fan map:** when a fan switches to a brand's map, should the map show **only
   that brand's pins**, or all pins? (Default: all pins, filtered by the layer rule only.)
3. **Advanced mode for brands:** open to every brand by toggle (current plan), or only to brands an
   admin allows?
4. **Custom icons** for drawn points (uploading images to the sprite): v1 or later? (Default: later;
   v1 uses circles + text.)
5. **Mobile adoption date** (D5).

---

## Progress log

Add one line per working session: date, agent/person, what was done, what's next.

- 2026-11-18: Plan written (decisions D1–D11 agreed with the owner). Next: Phase 1.
- 2026-11-28: Phase 1 done (Claude). `packages/map-style` (MapDoc types + zod, `buildStyle`/`buildMap`,
  `validateDoc`, `sanitizeDoc`, `cleanImportedStyle`, templates, `layerVisibleOnMap`; 25 tests).
  Migration `packages/db/prisma/sql/2026-11-28-custom-maps.sql` (checked on PGlite: idempotent, matches
  Prisma, `prisma migrate diff` empty, one-live index works). API: `brand/lib/custom-map-access.ts`,
  `brand/lib/mapbox-styles.ts`, `brand/server/custom-maps.ts`, `maps.custom.*` (+ `available`,
  `clearLive`, `canEdit`), `ar` `maps.list` (`viewerMaps`), `ar/rest/map-style.ts` mounted in both
  apps; 32 tests in `brand/__tests__/custom-maps.test.ts`. Deviations from the spec above:
  `DrawProps.style` is per theme (`{ light?, dark? }`), `DrawProps.kind: "text"` marks text-only
  points, templates strip `imports[].data` (Standard is fetched by mapbox-gl from the import URL),
  "has a published version" is `publishedBy != null` (cleared by unpublish) so lists never load
  the big `published` JSON. Not yet applied to any real database.
- 2026-11-28 (later): Phase 2 mostly built and checked in a browser (brand dev server on a local
  PGlite DB, `NEXT_PUBLIC_MAP_EDITOR=1`): full-screen editor with no sidebar, Wadzzo 3D light/dark,
  autosave + undo, "Use current view", Publish & set live (validate → thumbnail upload → v1, live),
  style endpoint (200, immutable cache, ETag), swipe Preview, Version history. Bugs found live and
  fixed: sanitize flagged `"building:part"` filter values and Standard's inline `data:image/png`
  LUT as URLs; mapbox-gl's CSS (`.mapboxgl-map { position: relative }`) collapsed an `absolute`
  container to 0 px. Switching light ↔ dark rebuilds the whole style (different sprites can't be
  diffed); camera is kept. Still to do in Phase 2: the `/pins/editor` maps list page. Style / Draw
  panels are placeholders until Phases 3–4.
- 2026-11-28: **Phase 2 done** (maps page at `/pins/editor`: My/Platform tabs, new-map dialog with
  Static Images previews of each template, duplicate, rename, list/unlist, set/stop live,
  unpublish, delete with preview). **Phase 3 done**: `@wadzzo/map-style` gained `standard-groups`,
  `classic-groups` (with `related` casings/shadows that hide with a group), `buildings`, `scale`
  (multiplies zoom-expression outputs; template value kept in layer `metadata["wz:base"]`) and
  `color` helpers (37 tests). Style tab: Standard form generated from `map.getSchema(importId)`
  (option names verified live against GL 3.32; `theme-data` and highlight/select colours hidden),
  Wadzzo Buildings section, classic groups. "Change light and dark together" switch.
  **Finding:** GL 3.32's style diff can't diff `imports` ("Cannot read properties of undefined
  (reading 'schema')" → full rebuild). `applyStyle` now applies import config through
  `setConfigProperty` and keeps the loaded imports in what the diff sees; checked in the browser:
  0 style reloads for config, paint and layout changes. Theme switches still reload (sprites differ).
- 2026-11-28: **Phase 4 done.** terra-draw 1.39 + mapbox-gl adapter 1.5 (`draw/terra.ts`,
  `draw/use-drawing.ts`): modes select, point, line, area (snapping to vertices), rectangle,
  circle, freehand, text (a point mode named "text"). terra-draw edits only the selected draw layer;
  `buildStyle({ skipDrawLayers })` now leaves out that layer's *shapes* but keeps its labels.
  terra-draw → doc on change/finish (200 ms debounce, one undo step); doc → terra-draw when the
  layer changes elsewhere (undo, panels, import). Circles/rectangles come back as editable polygons;
  Multi* geometries are split on import and kept untouched if terra-draw refuses them. terra-draw's
  sources/layers (`wz-td*`) are copied into each built style so the style diff doesn't remove them.
  Select mode `keyEvents: null`: Delete / ⌘D / Esc are the editor's shortcuts (through undo).
  Draw tab: layers (show/hide, lock, rename by double-click, reorder, delete), features (click →
  select + fit), GeoJSON/KML/GPX import (5 MB file cap, 5,000-feature limit). Right panel: layer
  name/visible/locked/zoom range/look per theme ("Same as light" for dark); feature label (text
  gets focus when placed), note, area/length (turf), own look (Advanced). Checked in the browser:
  area, text, GPX import, undo/redo, theme switch keeps the edited layer. Viewer popups:
  `drawPopupInfo(props)` in map-style; wired into `/pins` (Phase 5) and apps/ar (Phase 6).
- 2026-11-28: **Phase 5 done.** Layer API returns/accepts `mapIds` (create/update checked with
  `checkLayerMaps`; update replaces the links; left out = unchanged); layer dialog "Show on maps"
  (All maps / Some maps with a checklist; only shown with the editor flag on).
  `features/maps/active-map.ts`: per-device choice (`wadzzo-brand-active-map`), resolved against
  `maps.custom.available` → saved published map, else the brand's live map, else the platform's,
  else Default. `/pins` toolbar: `MapSwitcher` (Default / My maps / Platform maps, Live badge,
  unpublished greyed with an Edit link, Manage maps, New map → `/pins/editor?new=1`) and the
  **Edit map** pencil (on Default: "Create a map from Default"; hidden when an admin acts for a brand).
  `BaseMap customMap`: style from `mapStylePath` on our origin; Layers panel hides map type and
  terrain (2D/3D stays); the map remounts with the current camera when the map changes.
  **Finding:** a custom style imports Standard; the root style reports loaded before the import
  does, and `addSource` validation serializes the import → "Style is not done loading". So a custom
  map's children (sources, layers, user location) wait for the map's `load` event.
  Layers: `/pins` filters pins/hotspots/trails and the layer switcher on the client with
  `layerVisibleOnMap` (the brand's queries already load all its drops, so switching is instant);
  a picked/shown layer that isn't on the new map drops back to No layer with a toast.
  `layerMapWhere(map)` added to `shared/layers.ts` (tested) for the fan queries in Phase 6.
  Drawing notes: `DrawNotes` popup on custom maps; a click on a noted drawing doesn't start a pin.
  Checked in the browser: publish & set live, map picked automatically, switch Default ↔ custom,
  Gate A note popup, "Food stalls" layer linked to Festival night hidden on Default.
  Unrelated pre-existing failure: `apps/brand/tests/portal-access.test.ts` expects `/admin/creators`
  for a pure admin but the code returns `/admin/maps`.
- 2026-11-28: **Phase 6 done.** ar router: `pins.list`, `pins.layers`, `trails.nearby`,
  `trails.inArea` take optional `map` (custom map id or "default") and apply `layerMapWhere`;
  without it nothing changes (tested: `layerMapWhere(undefined)` = `{}`, mobile `/pins` passes no
  map unless `?map=` is sent). Mobile routes `/pins`, `/layers`, `/trails` pass `?map=` through
  (added param only; the contract is unchanged).
  apps/ar (now depends on `@wadzzo/map-style`): `lib/ar/active-map.ts` (per device,
  `wadzzo-ar-active-map`; falls back to the platform's live map, then Default). `MapCanvas` waits
  for `maps.list`, loads the custom style from its own origin, skips terrain on custom maps unless
  forced, and wraps the overlay + `DrawNotes` popup in `StyleGate` (renders after `style.load`, so
  sources aren't added before Standard's import is in). `LayerSheet` has a **Maps** row at the top
  (Default + `maps.list`, thumbnails, "by <brand>"); the map type itself stays in Settings, which
  applies to Default. **Deviation from §7.2:** the fan app keeps `pins.list` unfiltered (its cache is
  patched in place on collect) and filters on the client instead: `pins.layers({ map })` gives the
  layers on this map, `keepOnly` already prunes turned-on layers to those, and
  `useDiscoveryPinsQuery` (map + AR camera) also drops pins whose layer isn't on the map.
  Embeds: `MapEmbed.mapId` in `EmbedInput` (checked: the brand's own or its platform's published
  map), `EmbedDraft.mapId`, `EmbedConfig.mapId`; `/embed/[id]` resolves the map server-side with
  `embedMap()` (pick → brand's live → platform's live → Default; tested) and passes it to
  `EmbedClient`/`EmbedMap`, whose `pins.list` sends `map`. Embed editor: **Map** section ("Your
  live map" or a published map); a change reloads the preview iframe. No `?map=` override.
  Ops: the Mapbox public token's URL restrictions must allow each app origin that serves
  `/api/maps/.../style` (brand portal, fan app, embeds) — flagged to the owner.
  Checked in the browser (fan app on :3102 with a stubbed location): Maps row lists Default +
  Festival night once it's listed; switching Default ↔ Festival night swaps the style with no
  errors. Also fixed: `/pins` toolbar buttons were see-through in dark mode (`dark:bg-input/30`
  from the outline variant); they now use a solid card background.
- 2026-11-28: **`/pins` map UX (owner feedback).** The map-corner Layers button (six map types,
  View, Terrain), the toolbar map switcher and the Edit pencil are merged into one toolbar **Map**
  menu (`MapMenu` in `features/maps/map-switcher.tsx`): map tiles (Default with a Mapbox static
  preview of the current view, My maps with Live/Draft badges and a hover Edit link, New map,
  From the platform), View 2D/3D, and Edit this map / Customize this map (on Default) / Manage
  maps. `BaseMap typePicker={false}` on `/pins`: no Layers button, always the Default map type, no
  Terrain switch (terrain still shows when forced for a Hike trail). Other portal maps keep the
  Layers panel. Toolbar buttons have a solid background (`TOOLBAR_BUTTON`).
- 2026-11-28: **3D only where a map has it (owner request, everywhere).** `@wadzzo/map-style`
  `templateSupports3d` (wadzzo-3d, standard, standard-satellite) and `styleSupports3d` (Standard
  import, `fill-extrusion`/`model` layers); tested. Maps without 3D are drawn flat and their 3D
  switch is locked ("This map has no 3D view"); the viewer's 2D/3D choice is kept for maps that
  have 3D. Custom maps start from the template's answer and confirm it from the loaded style; map
  types: Default, Streets and Satellite have 3D, Outdoors/Light/Dark don't. Brand: `BaseMap`
  (+ terrain slot), the `/pins` Map menu and the Layers panel; shared state `setShownMap3d` /
  `useShownMap3d` in `map-mode.ts`. Fan app: `MapCanvas`, `EmbedMap`, the rail 2D/3D button, the
  embed's 3D button, the Settings / map style sheet (`useCan3d`), and the trail, directions and
  card maps (`useMapModeFor(base)`). `maps.list` and `embedMap()` return `has3d`.
  **Also fixed:** published styles kept the template's camera (e.g. Light & dark: New York, z11),
  so switching to such a map jumped the zoom. `buildStyle` now drops `center/zoom/pitch/bearing`
  (`withoutCamera`, tested) and the style endpoint strips it from maps published earlier.
- 2026-11-28: **Feature flag removed (owner: "it is a feature which will go on production").**
  `NEXT_PUBLIC_MAP_EDITOR` and `useMapEditorEnabled` are gone (`env.js`, `feature-flag.ts`); the
  maps page, editor, `/pins` Map menu (`MapMenu` lost its `editor` prop), layer "Show on maps"
  and the embed map choice are always on. Rollout step 3 updated: apply the migration first.
- 2026-11-29: **Studio-style editor (owner: "same UI and UX as Mapbox Studio"), steps 1–2 of 8.**
  Step 1 shell: dark top bar (☰ menu, "Maps › name", ⋮, save state, undo/redo, Light/Dark,
  Help, History, Settings, Preview, Publish + error count); left sidebar with Imports (basemap)
  and zoom / centre at the foot; properties panel docked beside the sidebar for the selection
  (replaces the right panel); search / zoom / compass top right; Settings and Help (⌘/) dialogs.
  Simple/Advanced mode removed (Studio has none). Step 2 Layers panel (`layers/`): toolbar
  (+ style layer / drawing layer / import, duplicate, hide, delete, shown/all count, find);
  Standard maps list top/middle/bottom slot boxes and the basemap's parts (`STANDARD_COMPONENTS`,
  click → that part's options); classic maps list folders by Mapbox's own `mapbox:group`;
  drag to reorder / move between slots; ops on light + dark (`@wadzzo/map-style` `layers.ts`,
  tested). Next: 3 Global tab, 4 property editor + zoom stops, 5 Select data / filters, 6 JSON,
  7 styles list, 8 Fonts / Images / History.
- 2026-11-30: **Studio steps 3–8.** (3) Global tab: projection, 3D lighting (ambient +
  directional, shadows), 3D terrain (adds `mapbox-dem`; note shown in browsers that block raised
  terrain, e.g. Brave), atmosphere (fog), snow, rain; root style keys, per theme or both.
  (4) Layer panel Style tab: every paint / layout property of the type from the style spec;
  editor column with Value / Zoom (linear, exponential, step + stops) / Data (categories or a
  numeric range, fields from on-screen features), code view for any expression, Clear value
  (`@wadzzo/map-style` `properties.ts`, tested). Rename from the header (both themes).
  (5) Select data tab: source, layer in the tiles (from the source's TileJSON), type, zoom extent,
  filter builder (all / any; is, is not, one of, comparisons, exists; geometry type) with a code
  view for filters it can't show (`filters.ts`, tested). (6) JSON: a layer's JSON (structure kept
  in step across themes), whole-style JSON to copy / download (map menu). (7) Maps list: search,
  status filter, sort, grid / list (remembered), status dots, bulk unpublish / delete.
  Folders need a DB column (not done). (8) Assets tab: fonts in use with Replace (Mapbox fonts),
  sprite images with previews and the layers using them (`assets.ts`, tested); History is the
  existing Version history. Uploading fonts / images needs our own glyph / sprite hosting (not
  done).
- 2026-11-30: **Studio step 9: Ask AI.** Top bar "Ask AI" opens a side panel: the person describes
  a change; the brand app saves the draft, then `maps.custom.aiEdit` (map edit access, one daily
  AI "text" generation via `withAiQuota`) queues a `map_style` job for the asker (job.creatorId =
  their user id, since platform maps have no brand). The worker (`src/map-style/`) reads the saved
  draft, sends the model a compact view of the style (`styleContextForAi`), gets strict
  structured edits (values as JSON text), converts them and keeps only those that pass
  `checkStyleEdits` (layer/property exist for the type, no new style-spec errors). Edit shapes:
  `StyleEdit` in `@wadzzo/agent-contract`; apply/check logic in `@wadzzo/map-style/ai-edits`.
  `maps.custom.aiPoll` returns steps and the result only to the asker. The panel lists the edits
  with checkboxes; Apply runs them as one undo step on the theme they were asked for. Gives up
  after 3 min if no worker answers. Not yet run end to end against the model locally (needs the
  worker with an OpenAI key and a multi-connection DB).
- 2026-11-29: **Ask AI tried against the model** (worker on the local in-memory DB, light-v11
  style). Water/parks/POI, night look and font swap passed. Fixed from those runs: summaries came
  back in Spanish; long values were sent cut off and copied back as broken JSON; the 40-edit cap
  was too small for a whole new look (now 120); a stray trailing bracket after a long expression
  is now tolerated. The last "thicker roads" run was not read back, and Apply has not been tried
  in the browser. Worker gained `DATABASE_POOL_MAX`.
- 2026-11-29: The local-dev Neon DB was brought up to the current schema (non-destructive diff
  in one transaction, platform rows seeded, pin-group coordinates backfilled from their pins,
  then `prisma/sql/2026-11-28-custom-maps.sql`). Old `Album`, `Song`, `User_Song` tables kept.
  Next.js upgraded 16.4.3 → 16.4.6 (security advisories); all three apps build.

### 2026-11-29: "New map" screen, Ask AI button and AI fixes

- **New map** is laid out like Mapbox Studio's "Create a style": Wadzzo 3D, a gallery (Standard,
  Faded, Monochrome, Light 2D, Dark 2D, Satellite), Classic styles, Start from scratch, Upload, a
  live preview (places, zoom, 3D, north, light of day) and Cancel / Customize. The map is created
  as "Untitled map" (or the file's name) and renamed in the editor. Standard variants are stored as
  a basemap import with its settings (`localTemplateStyle`); the grid's Faded/Monochrome
  thumbnails are tinted, because Static Images ignores basemap settings.
- **Ask AI button**: running border, glow and text shimmer (`.ai-button`, still with reduced motion).
- Fixed the editor crash on Fast Refresh (drawing tools starting on a removed map).
- **AI failures fixed** (found by running requests through the worker with the real model):
  settings packed into one `setRoot`; values without JSON quotes or with stray brackets; basemap
  options with wrong types (the model now gets each option's type and range from
  `STANDARD_OPTION_SPECS`, and values are checked and corrected, because Mapbox ignores wrong
  ones silently); `null` to reset an option; edits that change nothing; summaries claiming changes
  when there were none. Whatever still fails gets **one retry** with the reasons.
- The model now thinks before answering (`reasoning.effort: "medium"`): without it, big requests
  often came back with a single edit. It still can on occasion; the review list shows exactly what
  will change. A request takes longer as a result.
- 3D terrain stays flat in Brave (canvas privacy protection); the AI panel now says so.
- Re-read `STANDARD_OPTION_SPECS` from the styles' `schema` if Mapbox adds Standard options.

### 2026-11-29: Phases 7 and 8 finished (Claude)

- **Data tab** (`features/map-editor/sources/`): lists the map's sources and what uses each (layers,
  3D terrain); **Add source** takes a Mapbox tileset id (`owner.tileset` → `mapbox://`), a
  `mapbox://` or https TileJSON URL, a `{z}/{x}/{y}` template (vector, raster, raster-dem with tile
  size and zoom range) or a **GeoJSON upload** (≤ 20 MB, checked as GeoJSON, stored in our S3 bucket
  through `blobUploader`; `application/geo+json` added to `CREATOR_FILE_TYPES`). Only Mapbox and
  our bucket are accepted, the same rule `sanitizeDoc` applies on save. A source's panel renames it
  (layers and terrain follow), edits its address, lists its users, adds a layer from it, and deletes
  it once unused. Added, renamed and removed in light and dark together. Logic:
  `packages/map-style/src/sources.ts`.
- **Style settings** (bottom of Global): fonts (glyphs) and sprite addresses, checked; basemap
  imports added, changed (Standard / Standard Satellite) or removed.
- **Style JSON** (Map menu): now editable, for the theme being edited (drawings left out, reserved
  `wz-draw-`/`wz-pin` ids refused). Errors are marked in the line gutter and listed below (click to
  jump): syntax errors by line (`json-lines.ts`, since browsers don't say where), spec errors by
  path. Load file, Copy and Download (what viewers load), Revert, Apply (⌘↵). Applying with spec
  errors is allowed; publishing still blocks.
- **Inspect** (toolbar magnifier, or I): a card shows the layers under the pointer with geometry,
  data layer and properties; click pins it, a layer name selects it.
- **View menu** (eye, top right of the map): inspect, tile boundaries, label collision boxes,
  overdraw, and colour vision previews (protanopia, deuteranopia, tritanopia, greyscale; SVG colour
  matrices on the canvas only).
- **Slot** in Select data on maps with a basemap import (Bottom / Middle / Labels / Top).
- **Tour** (`tour.tsx`): five cards on first open (sidebar, drawing tools, Light/Dark, Ask AI,
  Publish), anchored by `data-tour`; seen flag in localStorage; Help → "Show the tour again". The
  help sheet lists I (inspect) and the Data tab.
- **Tests:** `sources.test.ts` (make / list / rename / remove, allowlist on save, and an exported
  Maputnik/Studio style that round-trips import → export losing only account fields and camera),
  `json-lines.test.ts`. map-style 108, api 193, storage 34, brand 40/41 (the failing one is the
  older `portal-access` test expecting `/admin/creators`).
- **Performance:** nothing outside the editor imports it (the route loads it with `ssr: false`);
  `/pins` only gains the new-map dialog, which uses mapbox-gl that `/pins` already loads. The style
  endpoint answers with a versioned ETag and 304.
- **Checked in the browser:** tour, add a Mapbox tileset, add a contour layer from it, rename the
  source (the layer followed), inspect, deuteranopia + tile boundaries, Style JSON error marker and
  jump, Style section. Fixed on the way: the inspect card's store selector returned a new array each
  time and looped ("Maximum update depth").
- **Still needs a person:** a real GeoJSON upload in the browser (needs S3 credentials locally),
  §11's manual QA on both platforms' brand URLs, old mobile build, small screens.


### 2026-12-05: Maps & layers panel on `/pins` (owner request: maps and layers as one feature)

- The toolbar's Map menu and layer switcher are replaced by one **Maps & layers** panel, docked on
  the left of the map (a sheet on phones), opened from one toolbar button ("Map A · Food stalls").
  Each map (thumbnail, name, Live / Draft, layer count) lists the layers that show on it; a layer on
  every map is listed under each, tagged All maps. The map shown is the map picked (a map row, or a
  layer inside a map that isn't open); eyes only add pins. New layer starts on the open map.
  Spec: `docs/superpowers/specs/2026-12-05-maps-and-layers-panel-design.md`. No API or DB change.
- "AI test" was published to v1 on the local-dev DB by a script: that database is ~12 KB/s from
  the owner's machine, so the Publish button's 5 s transaction times out there (not a code bug;
  production is near its database).
- 2026-12-07: **Layer designs** (spec `docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md`,
  plan `docs/superpowers/plans/2026-12-07-layers-own-map-designs.md`). Every design belongs to a layer
  or is a base look; the brand portal's Layers panel, the fan web and mobile load a layer's design
  when it's turned on. Map lists, Show on maps, set live and the map switchers are removed;
  `2026-12-07-drop-layer-map-links.sql` drops the old links after deploy.
