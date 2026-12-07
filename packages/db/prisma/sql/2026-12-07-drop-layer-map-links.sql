-- Run only after brand, ar and the API are deployed with layer designs
-- (2026-12-07-layer-designs.sql applied first, and that code live), and before deploying the code
-- whose schema.prisma no longer has `PinLayerMap`, `PinLayer.onDefault` or `MapEmbed.mapId`.
--
-- Layers no longer pick which maps they show on (docs/layers, layer designs): a layer can have its
-- own map design instead, and a website embed shows its brand's base look. Nothing reads these
-- any more. Drops the link table, the "Default only" column and the embed's map column (with its
-- foreign key). Destructive (the old links are gone) but safe to run more than once. By hand:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-07-drop-layer-map-links.sql

BEGIN;

DROP TABLE IF EXISTS "PinLayerMap";

ALTER TABLE "PinLayer" DROP COLUMN IF EXISTS "onDefault";

ALTER TABLE "MapEmbed" DROP CONSTRAINT IF EXISTS "MapEmbed_mapId_fkey";
ALTER TABLE "MapEmbed" DROP COLUMN IF EXISTS "mapId";

COMMIT;
