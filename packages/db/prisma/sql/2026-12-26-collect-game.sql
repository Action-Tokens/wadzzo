-- The game fans play to collect a pin in AR (null = no game). Safe to run at any time:
-- run it BEFORE the deploy that reads it, on every database the apps and the worker use.
ALTER TABLE "LocationGroup" ADD COLUMN IF NOT EXISTS "collectGame" TEXT;
ALTER TABLE "Hotspot" ADD COLUMN IF NOT EXISTS "collectGame" TEXT;
