-- "Default only" layers (docs/layers, Show on maps): `PinLayer.onDefault` in schema.prisma.
-- A layer with no maps ticked shows on every map, as before. Otherwise it shows only on the maps
-- ticked: its `PinLayerMap` rows (custom maps) and, when `onDefault`, the Default map.
-- Additive only (one column with a default; every existing layer keeps its behaviour) and safe to
-- run more than once. Run it before deploying the code that reads `onDefault`. By hand:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-05-layer-on-default.sql

ALTER TABLE "PinLayer" ADD COLUMN IF NOT EXISTS "onDefault" BOOLEAN NOT NULL DEFAULT false;
