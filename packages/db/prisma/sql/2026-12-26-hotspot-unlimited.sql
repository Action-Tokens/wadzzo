-- Hotspot drops saved with a collection limit of 0 ("unlimited" in the old form) had nothing left
-- to collect, so fans never saw them. Unlimited is 999999. Run once, after the deploy.
UPDATE "LocationGroup"
SET "limit" = 999999, "remaining" = 999999
WHERE "hotspotId" IS NOT NULL AND "limit" = 0 AND "remaining" = 0;
