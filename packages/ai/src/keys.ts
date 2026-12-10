import { AppError, ErrorCodes } from "@wadzzo/errors";

import { PROVIDER_INFO, type KeyStatus, type Provider, type Slot } from "./catalog";
import { decryptSecret, encryptSecret } from "./crypto";
import { newId, type SqlDb } from "./db";

/** A saved key, without the secret. */
export type StoredKey = {
  provider: Provider;
  last4: string;
  status: KeyStatus;
  statusMessage: string | null;
  checkedAt: Date | null;
  lastUsedAt: Date | null;
  models: string[];
};

/** A failing key is tried again after this long (or when the person presses Test). */
const RETRY_FAILING_MS = 30 * 60_000;

export async function listKeys(db: SqlDb, ownerId: string): Promise<StoredKey[]> {
  const rows = await db.$queryRawUnsafe<(StoredKey & { models: unknown })[]>(
    `SELECT provider, last4, status, "statusMessage", "checkedAt", "lastUsedAt", models
     FROM "AiProviderKey" WHERE "ownerId" = $1 ORDER BY provider`,
    ownerId,
  );
  return rows.map((r) => ({ ...r, models: Array.isArray(r.models) ? r.models : [] }));
}

/** Whether to try a saved key now: working, or failing long enough ago to try again. */
export const keyUsable = (k: Pick<StoredKey, "status" | "checkedAt">, now = Date.now()) =>
  k.status === "ok" || !k.checkedAt || now - new Date(k.checkedAt).getTime() > RETRY_FAILING_MS;

/** The decrypted key, or null when there is none (or it can't be read). */
export async function readKey(db: SqlDb, ownerId: string, provider: Provider) {
  const rows = await db.$queryRawUnsafe<{ encryptedKey: string }[]>(
    `SELECT "encryptedKey" FROM "AiProviderKey" WHERE "ownerId" = $1 AND provider = $2`,
    ownerId,
    provider,
  );
  const stored = rows[0]?.encryptedKey;
  if (!stored) return null;
  try {
    return decryptSecret(stored);
  } catch (e) {
    console.error(`[ai] can't read the ${provider} key of ${ownerId}`, e);
    return null;
  }
}

export async function saveKey(
  db: SqlDb,
  ownerId: string,
  provider: Provider,
  apiKey: string,
  models: string[],
) {
  await db.$executeRawUnsafe(
    `INSERT INTO "AiProviderKey"
       (id, "ownerId", provider, "encryptedKey", last4, status, "statusMessage", "checkedAt", models, "updatedAt")
     VALUES ($1, $2, $3, $4, $5, 'ok', NULL, now(), $6::jsonb, now())
     ON CONFLICT ("ownerId", provider) DO UPDATE SET
       "encryptedKey" = EXCLUDED."encryptedKey", last4 = EXCLUDED.last4, status = 'ok',
       "statusMessage" = NULL, "checkedAt" = now(), models = EXCLUDED.models, "updatedAt" = now()`,
    newId(),
    ownerId,
    provider,
    encryptSecret(apiKey),
    apiKey.slice(-4),
    JSON.stringify(models),
  );
}

export async function removeKey(db: SqlDb, ownerId: string, provider: Provider) {
  await db.$executeRawUnsafe(
    `DELETE FROM "AiProviderKey" WHERE "ownerId" = $1 AND provider = $2`,
    ownerId,
    provider,
  );
}

export async function markKey(
  db: SqlDb,
  ownerId: string,
  provider: Provider,
  status: KeyStatus,
  message: string | null,
  models?: string[],
) {
  await db
    .$executeRawUnsafe(
      `UPDATE "AiProviderKey" SET status = $3, "statusMessage" = $4, "checkedAt" = now(),
         models = COALESCE($5::jsonb, models), "updatedAt" = now()
       WHERE "ownerId" = $1 AND provider = $2`,
      ownerId,
      provider,
      status,
      message?.slice(0, 300) ?? null,
      models ? JSON.stringify(models) : null,
    )
    .catch((e: unknown) => console.error("[ai] markKey", e));
}

/** A call on the key worked: note it, and clear an old failure. */
export async function keyWorked(db: SqlDb, ownerId: string, provider: Provider) {
  await db
    .$executeRawUnsafe(
      `UPDATE "AiProviderKey" SET "lastUsedAt" = now(),
         status = 'ok', "statusMessage" = NULL,
         "checkedAt" = CASE WHEN status = 'ok' THEN "checkedAt" ELSE now() END
       WHERE "ownerId" = $1 AND provider = $2`,
      ownerId,
      provider,
    )
    .catch((e: unknown) => console.error("[ai] keyWorked", e));
}

/* ── Model choices ─────────────────────────────────────────────────────────── */

export type ModelChoice = { slot: Slot; provider: Provider; model: string };

export async function listChoices(db: SqlDb, ownerId: string): Promise<ModelChoice[]> {
  return db.$queryRawUnsafe<ModelChoice[]>(
    `SELECT slot, provider, model FROM "AiModelChoice" WHERE "ownerId" = $1`,
    ownerId,
  );
}

export async function setChoice(db: SqlDb, ownerId: string, c: ModelChoice) {
  await db.$executeRawUnsafe(
    `INSERT INTO "AiModelChoice" ("ownerId", slot, provider, model, "updatedAt")
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT ("ownerId", slot) DO UPDATE SET
       provider = EXCLUDED.provider, model = EXCLUDED.model, "updatedAt" = now()`,
    ownerId,
    c.slot,
    c.provider,
    c.model,
  );
}

export async function clearChoice(db: SqlDb, ownerId: string, slot: Slot) {
  await db.$executeRawUnsafe(
    `DELETE FROM "AiModelChoice" WHERE "ownerId" = $1 AND slot = $2`,
    ownerId,
    slot,
  );
}

/* ── Talking to the providers about a key ──────────────────────────────────── */

/**
 * Whether an error from a provider means the key itself is the problem: invalid (or not allowed)
 * or out of credits. Plain rate limits and outages aren't the key's fault, so they return null.
 */
export function classifyKeyError(e: unknown): { status: KeyStatus; message: string } | null {
  const err = e as {
    status?: number;
    code?: string | number;
    error?: { code?: string; status?: string };
    message?: string;
  } | null;
  const status = Number(err?.status ?? (typeof err?.code === "number" ? err.code : NaN));
  const text = `${String(err?.code ?? "")} ${err?.error?.code ?? ""} ${err?.error?.status ?? ""} ${err?.message ?? String(e)}`;
  if (
    /insufficient_quota|exceeded your current quota|billing|credit balance|RESOURCE_EXHAUSTED.*(quota|billing)|quota.*exceeded/i.test(
      text,
    )
  )
    return {
      status: "no_credits",
      message: "The provider says this key is out of credits or quota.",
    };
  if (
    status === 401 ||
    status === 403 ||
    /invalid_api_key|incorrect api key|API key not valid|API_KEY_INVALID|PERMISSION_DENIED|unauthorized/i.test(
      text,
    )
  )
    return { status: "invalid", message: "The provider rejected this key." };
  return null;
}

type ModelsResponse = {
  data?: { id: string }[];
  models?: { name: string; supportedGenerationMethods?: string[] }[];
  error?: { message?: string; code?: string | number; status?: string };
};

/**
 * The models a key can use, which also checks the key (a cheap call with no tokens).
 * Throws AI_KEY_REJECTED (with the reason) when the provider refuses it.
 */
export async function liveModels(provider: Provider, apiKey: string): Promise<string[]> {
  const res =
    provider === "openai"
      ? await fetch("https://api.openai.com/v1/models", {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(15_000),
        })
      : await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
          headers: { "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(15_000),
        });
  const body = (await res.json().catch(() => ({}))) as ModelsResponse;
  if (!res.ok) {
    const why = classifyKeyError({
      status: res.status,
      error: body.error,
      message: body.error?.message,
    });
    throw new AppError(ErrorCodes.AI_KEY_REJECTED, {
      message: `${PROVIDER_INFO[provider].label}: ${why?.message ?? body.error?.message ?? `the provider answered ${res.status}`}`,
      details: { status: why?.status ?? "error" },
    });
  }
  const ids =
    provider === "openai"
      ? (body.data ?? []).map((m) => m.id)
      : (body.models ?? [])
          .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
          .map((m) => m.name.replace(/^models\//, ""));
  return [...new Set(ids)].sort();
}
