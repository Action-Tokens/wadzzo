-- Hunts: how many fans can play (null = no limit). Run after the deploy that reads it.
ALTER TABLE "Hunt" ADD COLUMN IF NOT EXISTS "maxPlayers" INTEGER;
