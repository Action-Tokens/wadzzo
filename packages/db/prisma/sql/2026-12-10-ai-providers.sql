-- AI providers and usage (docs/ai/README.md): `model AiUsage`, `AiProviderKey` and
-- `AiModelChoice` in schema.prisma. Brands save their own OpenAI / Gemini keys (encrypted) and
-- pick models; every AI call is logged with its tokens and cost.
-- Additive only (three new tables and their indexes; no data changes) and safe to run more than
-- once. Run it before deploying the code that writes `AiUsage`. By hand:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/2026-12-10-ai-providers.sql
--
-- Afterwards `prisma db push` reports no changes.

BEGIN;

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiUsage" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "creatorId" TEXT,
    "platformId" TEXT NOT NULL DEFAULT 'wadzzo',
    "operation" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'openai',
    "keySource" TEXT NOT NULL DEFAULT 'platform',
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedInputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "reasoningTokens" INTEGER NOT NULL DEFAULT 0,
    "images" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "error" TEXT,
    "jobId" TEXT,
    "mapId" TEXT,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiProviderKey" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "encryptedKey" TEXT NOT NULL,
    "last4" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "statusMessage" TEXT,
    "checkedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "models" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiProviderKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiModelChoice" (
    "ownerId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiModelChoice_pkey" PRIMARY KEY ("ownerId","slot")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AiUsage_creatorId_createdAt_idx" ON "AiUsage"("creatorId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AiUsage_userId_createdAt_idx" ON "AiUsage"("userId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AiUsage_platformId_createdAt_idx" ON "AiUsage"("platformId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AiUsage_jobId_idx" ON "AiUsage"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AiProviderKey_ownerId_provider_key" ON "AiProviderKey"("ownerId", "provider");

COMMIT;
