-- Treasure hunts (docs/hunts): trails become hunts, and a hunt gets its paper map.
-- STEP 1 OF 2. Run BEFORE deploying the code that needs it. Safe to run more than once.
--
--   Trail     -> Hunt      (+ "huntMap", "mapImage")
--   TrailStop -> HuntStop  ("trailId" -> "huntId")
--   TrailRun  -> HuntRun   ("trailId" -> "huntId")
--   LocationGroup."huntOwnerId" is added and filled from "trailOwnerId"
--
-- No rows are changed or lost. The site that is running while this runs still asks for the old
-- names on every pin load, so they keep working: views stand in for the old tables and the old
-- column stays. Step 2 (2026-12-21-treasure-hunts-cleanup.sql) removes them after the deploy.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-21-treasure-hunts.sql

BEGIN;

-- Give up rather than make the site wait behind a long query; just run it again.
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    r RECORD;
BEGIN
    IF to_regclass('"Hunt"') IS NULL THEN
        ALTER TABLE "Trail" RENAME TO "Hunt";
        ALTER TABLE "TrailStop" RENAME TO "HuntStop";
        ALTER TABLE "TrailRun" RENAME TO "HuntRun";
        ALTER TABLE "HuntStop" RENAME COLUMN "trailId" TO "huntId";
        ALTER TABLE "HuntRun" RENAME COLUMN "trailId" TO "huntId";
    END IF;

    -- Constraints (their indexes follow), then the indexes that aren't constraints.
    FOR r IN
        SELECT conrelid::regclass AS tbl, conname AS name FROM pg_constraint
        WHERE conrelid IN ('"Hunt"'::regclass, '"HuntStop"'::regclass, '"HuntRun"'::regclass)
          AND conname LIKE 'Trail%'
    LOOP
        EXECUTE format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', r.tbl, r.name,
            replace(replace(r.name, 'Trail', 'Hunt'), 'trailId', 'huntId'));
    END LOOP;
    FOR r IN
        SELECT c.relname AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
        WHERE i.indrelid IN ('"Hunt"'::regclass, '"HuntStop"'::regclass, '"HuntRun"'::regclass)
          AND c.relname LIKE 'Trail%'
    LOOP
        EXECUTE format('ALTER INDEX %I RENAME TO %I', r.name,
            replace(replace(r.name, 'Trail', 'Hunt'), 'trailId', 'huntId'));
    END LOOP;
END $$;

ALTER TABLE "Hunt" ADD COLUMN IF NOT EXISTS "huntMap" JSONB;
ALTER TABLE "Hunt" ADD COLUMN IF NOT EXISTS "mapImage" TEXT;

ALTER TABLE "LocationGroup" ADD COLUMN IF NOT EXISTS "huntOwnerId" TEXT;
CREATE INDEX IF NOT EXISTS "LocationGroup_huntOwnerId_idx" ON "LocationGroup"("huntOwnerId");
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LocationGroup_huntOwnerId_fkey') THEN
        ALTER TABLE "LocationGroup" ADD CONSTRAINT "LocationGroup_huntOwnerId_fkey"
            FOREIGN KEY ("huntOwnerId") REFERENCES "Hunt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    -- After step 2 the old column is gone and there is nothing left to copy.
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = current_schema()
                 AND table_name = 'LocationGroup' AND column_name = 'trailOwnerId') THEN
        UPDATE "LocationGroup" SET "huntOwnerId" = "trailOwnerId"
        WHERE "trailOwnerId" IS NOT NULL AND "huntOwnerId" IS NULL;

        -- The old names, for the site that is still running (plain views: they read and write).
        CREATE OR REPLACE VIEW "Trail" AS
            SELECT "id", "creatorId", "title", "description", "coverImage", "mode", "order", "color",
                   "path", "distanceMetres", "estMinutes", "minLat", "maxLat", "minLng", "maxLng",
                   "startDate", "endDate", "status", "reviewNote", "publishedAt", "hidden",
                   "stopDefaults", "rewardGroupId", "rewardMinStops", "layerId", "createdAt",
                   "updatedAt", "platformId"
            FROM "Hunt";
        CREATE OR REPLACE VIEW "TrailStop" AS
            SELECT "id", "huntId" AS "trailId", "locationGroupId", "position", "required", "clue"
            FROM "HuntStop";
        CREATE OR REPLACE VIEW "TrailRun" AS
            SELECT "id", "userId", "huntId" AS "trailId", "startedAt", "completedAt",
                   "rewardConsumerId", "platformId"
            FROM "HuntRun";
    END IF;
END $$;

COMMIT;
