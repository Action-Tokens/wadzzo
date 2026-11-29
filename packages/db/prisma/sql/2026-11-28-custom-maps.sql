-- Custom maps (docs/map-editor): `model CustomMap`, `CustomMapVersion`, `PinLayerMap` and
-- `MapEmbed.mapId` in schema.prisma. Brands and admins design their own maps in the brand
-- portal's map editor; pin layers can be linked to the maps they show on.
-- Additive only (three new tables, one nullable column, indexes and foreign keys; no data
-- changes) and safe to run more than once. Run it before deploying the code that reads
-- `CustomMap`. By hand:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-11-28-custom-maps.sql
--
-- Afterwards `prisma db push` reports no changes. The partial unique index
-- "CustomMap_one_live_per_owner" can't be written in Prisma; it lives only here.

BEGIN;

CREATE TABLE IF NOT EXISTS "CustomMap" (
    "id" TEXT NOT NULL,
    "platformId" TEXT NOT NULL,
    "creatorId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "template" TEXT NOT NULL,
    "listed" BOOLEAN NOT NULL DEFAULT false,
    "draft" JSONB NOT NULL,
    "draftRev" INTEGER NOT NULL DEFAULT 0,
    "draftUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "draftUpdatedBy" TEXT,
    "published" JSONB,
    "publishedVersion" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "publishedBy" TEXT,
    "isLive" BOOLEAN NOT NULL DEFAULT false,
    "thumbnailUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomMap_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CustomMapVersion" (
    "id" TEXT NOT NULL,
    "mapId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "doc" JSONB NOT NULL,
    "built" JSONB NOT NULL,
    "note" TEXT,
    "publishedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomMapVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PinLayerMap" (
    "layerId" TEXT NOT NULL,
    "mapId" TEXT NOT NULL,
    CONSTRAINT "PinLayerMap_pkey" PRIMARY KEY ("layerId","mapId")
);

ALTER TABLE "MapEmbed" ADD COLUMN IF NOT EXISTS "mapId" TEXT;

CREATE INDEX IF NOT EXISTS "CustomMap_platformId_idx" ON "CustomMap"("platformId");
CREATE INDEX IF NOT EXISTS "CustomMap_creatorId_idx" ON "CustomMap"("creatorId");
CREATE UNIQUE INDEX IF NOT EXISTS "CustomMapVersion_mapId_version_key"
    ON "CustomMapVersion"("mapId", "version");
CREATE INDEX IF NOT EXISTS "PinLayerMap_mapId_idx" ON "PinLayerMap"("mapId");

-- One live map per owner (a brand, or a platform when creatorId is null).
CREATE UNIQUE INDEX IF NOT EXISTS "CustomMap_one_live_per_owner"
    ON "CustomMap" ("platformId", COALESCE("creatorId", '')) WHERE "isLive";

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CustomMap_platformId_fkey') THEN
    ALTER TABLE "CustomMap"
      ADD CONSTRAINT "CustomMap_platformId_fkey" FOREIGN KEY ("platformId")
      REFERENCES "Platform"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CustomMap_creatorId_fkey') THEN
    ALTER TABLE "CustomMap"
      ADD CONSTRAINT "CustomMap_creatorId_fkey" FOREIGN KEY ("creatorId")
      REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CustomMapVersion_mapId_fkey') THEN
    ALTER TABLE "CustomMapVersion"
      ADD CONSTRAINT "CustomMapVersion_mapId_fkey" FOREIGN KEY ("mapId")
      REFERENCES "CustomMap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PinLayerMap_layerId_fkey') THEN
    ALTER TABLE "PinLayerMap"
      ADD CONSTRAINT "PinLayerMap_layerId_fkey" FOREIGN KEY ("layerId")
      REFERENCES "PinLayer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PinLayerMap_mapId_fkey') THEN
    ALTER TABLE "PinLayerMap"
      ADD CONSTRAINT "PinLayerMap_mapId_fkey" FOREIGN KEY ("mapId")
      REFERENCES "CustomMap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'MapEmbed_mapId_fkey') THEN
    ALTER TABLE "MapEmbed"
      ADD CONSTRAINT "MapEmbed_mapId_fkey" FOREIGN KEY ("mapId")
      REFERENCES "CustomMap"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;
