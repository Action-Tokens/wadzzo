-- Treasure hunts, STEP 2 OF 2: removes the old trail names left by 2026-12-21-treasure-hunts.sql.
-- Run only AFTER the new code is live on every app (brand, ar, market, express): code from before
-- it stops working once this runs. Safe to run more than once. The data is in the Hunt tables.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-21-treasure-hunts-cleanup.sql

BEGIN;

SET LOCAL lock_timeout = '5s';

DROP VIEW IF EXISTS "TrailRun";
DROP VIEW IF EXISTS "TrailStop";
DROP VIEW IF EXISTS "Trail";
ALTER TABLE "LocationGroup" DROP COLUMN IF EXISTS "trailOwnerId";

COMMIT;
