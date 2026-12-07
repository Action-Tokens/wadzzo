-- Layer designs (docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md):
-- `CustomMap.layerId` in schema.prisma. A map design now belongs to one pin layer (turning the
-- layer on loads it), or is its owner's base look (`isLive`, no layer).
-- Adds one nullable column, a unique index and a foreign key, and deletes the designs that are
-- neither a layer's nor a base look (on production on 2026-12-07: 4 test maps named "Untitled
-- map", approved for deletion; their versions go with them, embeds pointing at them fall back).
-- Safe to run more than once. Run it before deploying the code that reads `layerId`. By hand:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-07-layer-designs.sql

BEGIN;

ALTER TABLE "CustomMap" ADD COLUMN IF NOT EXISTS "layerId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "CustomMap_layerId_key" ON "CustomMap"("layerId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CustomMap_layerId_fkey') THEN
    ALTER TABLE "CustomMap"
      ADD CONSTRAINT "CustomMap_layerId_fkey" FOREIGN KEY ("layerId")
      REFERENCES "PinLayer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DELETE FROM "CustomMap" WHERE "layerId" IS NULL AND "isLive" = false;

COMMIT;
