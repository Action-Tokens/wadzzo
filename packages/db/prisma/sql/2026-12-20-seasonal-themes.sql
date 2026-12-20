-- Seasonal themes: `model SeasonalTheme` in schema.prisma. A super admin switches the Christmas
-- and Happy New Year decorations on per platform, each with its first and last day.
-- Additive only (one new table and its foreign key; no data changes) and safe to run more than
-- once. Until it runs, every site shows the default dates (on for the root platform only). By hand:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-20-seasonal-themes.sql
--
-- Afterwards `prisma db push` reports no changes for this table.

BEGIN;

-- CreateTable
CREATE TABLE IF NOT EXISTS "SeasonalTheme" (
    "platformId" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonalTheme_pkey" PRIMARY KEY ("platformId","theme")
);

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SeasonalTheme_platformId_fkey') THEN
        ALTER TABLE "SeasonalTheme" ADD CONSTRAINT "SeasonalTheme_platformId_fkey"
            FOREIGN KEY ("platformId") REFERENCES "Platform"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

COMMIT;
