import type { Slot } from "./catalog";
import type { SqlDb } from "./db";

/**
 * The free daily allowance on the platform's keys, per brand, per UTC day. Used when a brand
 * has no working key of its own. Admins aren't limited. Counts live in
 * Creator.extraFields.aiUsage ({ day, text, image }), as before this package existed.
 */
export type QuotaKind = "text" | "image";
export const quotaKindOf = (slot: Slot): QuotaKind => (slot === "image" ? "image" : "text");

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d;
};
export const freeDailyLimit = (): Record<QuotaKind, number> => ({
  text: num(process.env.AI_FREE_DAILY_TEXT, 50),
  image: num(process.env.AI_FREE_DAILY_IMAGE, 10),
});

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Take one of today's free uses in a single statement, so two requests at once can't both pass
 * the limit or lose each other's count. A new UTC day starts the counts again; other extraFields
 * keys are kept. False when the limit is reached (or the person isn't a brand).
 */
export async function reserveFreeUse(db: SqlDb, userId: string, kind: QuotaKind) {
  const rows = await db.$executeRawUnsafe(
    `UPDATE "Creator"
     SET "extraFields" = jsonb_set(
       COALESCE("extraFields", '{}'::jsonb),
       '{aiUsage}',
       CASE WHEN "extraFields"->'aiUsage'->>'day' = $2
         THEN jsonb_set(
           "extraFields"->'aiUsage',
           ARRAY[$3::text],
           to_jsonb(COALESCE(("extraFields"->'aiUsage'->>$3::text)::int, 0) + 1)
         )
         ELSE jsonb_build_object('day', $2::text, 'text', 0, 'image', 0)
           || jsonb_build_object($3::text, 1)
       END
     )
     WHERE id = $1
       AND (
         "extraFields"->'aiUsage'->>'day' IS DISTINCT FROM $2
         OR COALESCE(("extraFields"->'aiUsage'->>$3::text)::int, 0) < $4
       )`,
    userId,
    today(),
    kind,
    freeDailyLimit()[kind],
  );
  return rows > 0;
}

/** Give back a free use whose call failed (only if it is still the same day). */
export async function refundFreeUse(db: SqlDb, userId: string, kind: QuotaKind) {
  await db
    .$executeRawUnsafe(
      `UPDATE "Creator"
       SET "extraFields" = jsonb_set(
         "extraFields",
         ARRAY['aiUsage', $3::text],
         to_jsonb(GREATEST(COALESCE(("extraFields"->'aiUsage'->>$3::text)::int, 0) - 1, 0))
       )
       WHERE id = $1 AND "extraFields"->'aiUsage'->>'day' = $2`,
      userId,
      today(),
      kind,
    )
    .catch((e: unknown) => console.error("[ai] refund", e));
}

/** Free uses left today for this brand. */
export async function freeUsesLeft(db: SqlDb, userId: string): Promise<Record<QuotaKind, number>> {
  const limit = freeDailyLimit();
  const rows = await db.$queryRawUnsafe<
    { usage: { day?: string; text?: number; image?: number } | null }[]
  >(`SELECT "extraFields"->'aiUsage' AS usage FROM "Creator" WHERE id = $1`, userId);
  const u = rows[0]?.usage;
  const used = u?.day === today() ? u : {};
  return {
    text: Math.max(0, limit.text - (used.text ?? 0)),
    image: Math.max(0, limit.image - (used.image ?? 0)),
  };
}
