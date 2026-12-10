-- Event finder (docs/event-finder/README.md): `model EventWatch` and `model FoundEvent` in
-- schema.prisma. An admin sets up a daily event search for a brand and an area; the worker drops
-- live event pins for the brand and remembers each event so it is never pinned twice.
-- Additive only (two new tables and their indexes; no data changes) and safe to run more than
-- once. Run it before deploying the code that uses them. By hand:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-10-event-finder.sql
--
-- Afterwards `prisma db push` reports no changes for these tables.

BEGIN;

-- CreateTable
CREATE TABLE IF NOT EXISTS "EventWatch" (
    "id" TEXT NOT NULL,
    "platformId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "areaName" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "radiusKm" DOUBLE PRECISION NOT NULL,
    "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "maxPinsPerRun" INTEGER NOT NULL DEFAULT 10,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Chicago',
    "runHour" INTEGER NOT NULL DEFAULT 6,
    "collectionLimit" INTEGER NOT NULL DEFAULT 999999,
    "autoCollect" BOOLEAN NOT NULL DEFAULT false,
    "layerId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRunAt" TIMESTAMP(3),
    "lastRunSummary" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventWatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FoundEvent" (
    "id" TEXT NOT NULL,
    "watchId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "platformId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "venueName" TEXT,
    "address" TEXT,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "gPlaceId" TEXT,
    "url" TEXT,
    "locationGroupId" TEXT,
    "creatorEventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FoundEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EventWatch_active_nextRunAt_idx" ON "EventWatch"("active", "nextRunAt");
CREATE INDEX IF NOT EXISTS "EventWatch_platformId_idx" ON "EventWatch"("platformId");
CREATE INDEX IF NOT EXISTS "EventWatch_creatorId_idx" ON "EventWatch"("creatorId");
CREATE UNIQUE INDEX IF NOT EXISTS "FoundEvent_creatorId_fingerprint_key" ON "FoundEvent"("creatorId", "fingerprint");
CREATE INDEX IF NOT EXISTS "FoundEvent_watchId_createdAt_idx" ON "FoundEvent"("watchId", "createdAt");
CREATE INDEX IF NOT EXISTS "FoundEvent_creatorId_startDate_idx" ON "FoundEvent"("creatorId", "startDate");

-- AddForeignKey (deleting a brand deletes its watches; deleting a watch deletes its records)
DO $$ BEGIN
    ALTER TABLE "EventWatch" ADD CONSTRAINT "EventWatch_creatorId_fkey"
        FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    ALTER TABLE "FoundEvent" ADD CONSTRAINT "FoundEvent_watchId_fkey"
        FOREIGN KEY ("watchId") REFERENCES "EventWatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

COMMIT;
