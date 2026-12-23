-- Hunts lose "Getting around" (walk / hike / bike / drive): every hunt is walked (docs/hunts).
--
-- Run it only AFTER the code without `Hunt.mode` is live: the code before it still reads the column.
-- Safe to run twice. Keeps every hunt; only the one column goes.
--
-- The old "Trail" stand-in view (from 2026-12-21-treasure-hunts.sql, until its cleanup step runs)
-- reads the column too, so it is put back without it.

BEGIN;

DO $$
DECLARE
    had_view boolean := EXISTS (
        SELECT 1 FROM information_schema.views
        WHERE table_schema = current_schema() AND table_name = 'Trail');
BEGIN
    IF had_view THEN
        DROP VIEW "Trail";
    END IF;

    ALTER TABLE "Hunt" DROP COLUMN IF EXISTS "mode";

    IF had_view THEN
        CREATE VIEW "Trail" AS
            SELECT "id", "creatorId", "title", "description", "coverImage", "order", "color",
                   "path", "distanceMetres", "estMinutes", "minLat", "maxLat", "minLng", "maxLng",
                   "startDate", "endDate", "status", "reviewNote", "publishedAt", "hidden",
                   "stopDefaults", "rewardGroupId", "rewardMinStops", "layerId", "createdAt",
                   "updatedAt", "platformId"
            FROM "Hunt";
    END IF;
END $$;

COMMIT;
