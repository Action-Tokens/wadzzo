import type { Db, MuralStatus, Prisma } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { platformScope, type PlatformContext } from "@wadzzo/platform/server";
import { z } from "zod";

/**
 * Mural review, for admins (routers/admin/murals.ts) and brands (routers/murals.ts). `ctx.platform`
 * says whose murals: the deployment's for an admin, always the brand's own platform for a brand.
 */
export type MuralCtx = PlatformContext & { db: Db };

type Tx = Prisma.TransactionClient;

/** Flags shown on review rows (plan §9). */
export const NEW_ACCOUNT_DAYS = 7;
const QUICK_CONFIRM_MS = 2 * 60_000;
const DUPLICATE_RADIUS_M = 50;
const SCREEN_OBJECTS = [
  "laptop",
  "computer monitor",
  "television",
  "mobile phone",
  "tablet computer",
  "computer",
  "display device",
];

function distanceM(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function boxAround(lat: number, lng: number, radiusM: number) {
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return {
    latitude: { gte: lat - dLat, lte: lat + dLat },
    longitude: { gte: lng - dLng, lte: lng + dLng },
  };
}

export function getSettings(db: Db | Tx) {
  return db.muralSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1 },
  });
}

type VisionJson = {
  skipped?: boolean;
  screens?: { name: string; score: number; area: number }[];
  webFullMatches?: number;
  clip?: { score: number }[];
};

/** Something Cloud Vision saw but didn't reject on — worth a human look. */
function borderline(vision: unknown) {
  const v = (vision ?? {}) as VisionJson;
  if (v.skipped) return false;
  const screen = (v.screens ?? []).some((o) => SCREEN_OBJECTS.includes(o.name.toLowerCase()));
  const weakArt = (v.clip ?? []).every((c) => c.score < 0.7);
  return screen || weakArt;
}

/**
 * Coins live in one balance per (user, platform): the platform they were
 * earned on. Adjustments go back to the balance the coins came from.
 */
async function adjust(
  tx: Tx,
  userId: string,
  platformId: string,
  amount: number,
  reason: "MURAL_REVOKE" | "ADMIN_ADJUST",
  muralId: string,
  note: string,
) {
  await tx.coinLedger.create({
    data: { userId, amount, reason, muralId, note, platformId },
  });
  await tx.coinBalance.upsert({
    where: { userId_platformId: { userId, platformId } },
    update: { balance: { increment: amount } },
    create: { userId, platformId, balance: Math.max(0, amount) },
  });
}

/**
 * Per user and platform balance: what they earned from this mural and what's
 * currently left of it after earlier revokes/restores.
 */
export async function coinPosition(tx: Db | Tx, muralId: string) {
  const rows = await tx.coinLedger.groupBy({
    by: ["userId", "platformId", "reason"],
    where: { muralId },
    _sum: { amount: true },
  });
  const by = new Map<string, { userId: string; platformId: string; earned: number; net: number }>();
  for (const r of rows) {
    const key = `${r.userId}:${r.platformId}`;
    const p = by.get(key) ?? {
      userId: r.userId,
      platformId: r.platformId,
      earned: 0,
      net: 0,
    };
    const amount = r._sum.amount ?? 0;
    if (r.reason === "MURAL_SCAN" || r.reason === "MURAL_DISCOVERY") p.earned += amount;
    p.net += amount;
    by.set(key, p);
  }
  return [...by.values()];
}

/** FRAUD: take back each user's remaining coins from the mural, floored at their balance. */
async function revoke(tx: Tx, muralId: string) {
  const users = new Set<string>();
  let coins = 0;
  for (const p of await coinPosition(tx, muralId)) {
    const { userId, platformId } = p;
    if (p.net <= 0) continue;
    const bal = await tx.coinBalance.findUnique({
      where: { userId_platformId: { userId, platformId } },
    });
    const take = Math.min(p.net, Math.max(0, bal?.balance ?? 0));
    const note =
      take < p.net
        ? `Rejected as fraud (balance covered ${take} of ${p.net})`
        : "Rejected as fraud";
    // Only what was actually taken moves the balance; a later restore gives
    // back exactly that (earned − net). The shortfall is noted, not owed.
    await adjust(tx, userId, platformId, -take, "MURAL_REVOKE", muralId, note);
    if (take < p.net)
      await tx.coinLedger.create({
        data: {
          userId,
          amount: 0,
          reason: "MURAL_REVOKE",
          muralId,
          note: `Uncollectable ${p.net - take}`,
          platformId,
        },
      });
    users.add(userId);
    coins += take;
  }
  return { users: users.size, coins };
}

/** Undo of a FRAUD reject: give back what was actually taken. */
async function restore(tx: Tx, muralId: string) {
  for (const p of await coinPosition(tx, muralId)) {
    const taken = p.earned - p.net;
    if (taken > 0)
      await adjust(
        tx,
        p.userId,
        p.platformId,
        taken,
        "ADMIN_ADJUST",
        muralId,
        "Restored — fraud rejection undone",
      );
  }
}

/** Every id must be a mural the reviewer may manage (NOT_FOUND otherwise). */
export async function assertMuralsInScope(ctx: MuralCtx, ids: string[]) {
  const found = await ctx.db.mural.count({
    where: { id: { in: ids }, ...platformScope(ctx) },
  });
  if (found !== new Set(ids).size)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Mural not found" });
}

export const muralStatusSchema = z.enum(["DISCOVERED", "PENDING", "APPROVED", "REJECTED"]);

export async function muralCounts(ctx: MuralCtx) {
  const rows = await ctx.db.mural.groupBy({
    by: ["status"],
    where: { mergedIntoId: null, ...platformScope(ctx) },
    _count: { _all: true },
  });
  const out: Record<MuralStatus, number> = {
    DISCOVERED: 0,
    PENDING: 0,
    APPROVED: 0,
    REJECTED: 0,
  };
  for (const r of rows) out[r.status] = r._count._all;
  return out;
}

export async function listMurals(ctx: MuralCtx, status: MuralStatus) {
  const settings = await getSettings(ctx.db);
  const murals = await ctx.db.mural.findMany({
    where: {
      status,
      mergedIntoId: null,
      ...platformScope(ctx),
    },
    orderBy: status === "PENDING" ? { updatedAt: "asc" } : { updatedAt: "desc" },
    take: 500,
    include: {
      scans: {
        where: { discoveryRank: { not: null } },
        orderBy: { discoveryRank: "asc" },
        select: {
          createdAt: true,
          discoveryRank: true,
          vision: true,
          user: {
            select: { id: true, name: true, image: true, joinedAt: true },
          },
        },
      },
    },
  });

  // Possible duplicates: another live mural within 50 m.
  const live = await ctx.db.mural.findMany({
    where: {
      mergedIntoId: null,
      status: { not: "REJECTED" },
      ...platformScope(ctx),
    },
    select: { id: true, latitude: true, longitude: true },
  });

  const now = Date.now();
  return {
    confirmationsNeeded: settings.confirmationsNeeded,
    murals: murals.map((m) => {
      const finders = m.scans;
      const newAccounts = finders.filter(
        (s) => s.user.joinedAt && now - s.user.joinedAt.getTime() < NEW_ACCOUNT_DAYS * 86_400_000,
      ).length;
      const times = finders.map((s) => s.createdAt.getTime()).sort((a, b) => a - b);
      const quick = times.some((t, i) => i > 0 && t - times[i - 1]! < QUICK_CONFIRM_MS);
      const duplicates = live.filter(
        (o) => o.id !== m.id && distanceM(m, o) <= DUPLICATE_RADIUS_M,
      ).length;
      return {
        id: m.id,
        title: m.title ?? m.autoTitle,
        autoTitled: !m.title,
        artist: m.artist,
        coverUrl: m.coverUrl,
        latitude: m.latitude,
        longitude: m.longitude,
        status: m.status,
        rejectReason: m.rejectReason,
        distinctScanners: m.distinctScanners,
        scanCount: m.scanCount,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
        finders: finders.map((s) => ({
          ...s.user,
          rank: s.discoveryRank,
          at: s.createdAt,
        })),
        flags: {
          newAccounts,
          quickConfirm: quick,
          borderline: finders.some((s) => borderline(s.vision)),
          duplicates,
        },
      };
    }),
  };
}

export async function muralById(ctx: MuralCtx, id: string) {
  const mural = await ctx.db.mural.findUnique({
    where: { id: id },
    include: {
      discoverer: { select: { id: true, name: true, image: true } },
      scans: {
        orderBy: { createdAt: "asc" },
        include: {
          user: {
            select: { id: true, name: true, image: true, joinedAt: true },
          },
        },
      },
    },
  });
  if (!mural) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND);
  await assertMuralsInScope(ctx, [mural.id]);

  const nearby = await ctx.db.mural.findMany({
    where: {
      id: { not: mural.id },
      mergedIntoId: null,
      ...platformScope(ctx),
      ...boxAround(mural.latitude, mural.longitude, DUPLICATE_RADIUS_M),
    },
    select: {
      id: true,
      title: true,
      autoTitle: true,
      coverUrl: true,
      status: true,
      latitude: true,
      longitude: true,
      scanCount: true,
    },
  });
  const coins = await ctx.db.coinLedger.aggregate({
    where: { muralId: mural.id, amount: { gt: 0 } },
    _sum: { amount: true },
  });

  return {
    ...mural,
    coinsPaid: coins._sum.amount ?? 0,
    scans: mural.scans.map((s) => ({
      id: s.id,
      createdAt: s.createdAt,
      keyframes: s.keyframes,
      platform: s.platform,
      latitude: s.latitude,
      longitude: s.longitude,
      accuracyM: s.accuracyM,
      discoveryRank: s.discoveryRank,
      coinsAwarded: s.coinsAwarded,
      borderline: borderline(s.vision),
      newAccount: Boolean(
        s.user.joinedAt && Date.now() - s.user.joinedAt.getTime() < NEW_ACCOUNT_DAYS * 86_400_000,
      ),
      vision: s.vision as VisionJson & {
        labels?: { description: string; score: number }[];
      },
      user: s.user,
    })),
    duplicates: nearby
      .map((n) => ({
        ...n,
        title: n.title ?? n.autoTitle,
        distanceM: Math.round(distanceM(mural, n)),
      }))
      .filter((n) => n.distanceM <= DUPLICATE_RADIUS_M),
  };
}

export const decideSchema = z.object({
  ids: z.array(z.string()).min(1).max(200),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
  reason: z.enum(["NOT_A_MURAL", "FRAUD"]).optional(),
});

/** `movesCoins`: may reject as fraud (coins are taken back) and undo that. */
export async function decideMurals(
  ctx: MuralCtx,
  input: z.infer<typeof decideSchema>,
  by: { userId: string; movesCoins: boolean },
) {
  if (input.status === "REJECTED" && !input.reason) {
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: "Pick a reason for rejecting",
    });
  }
  await assertMuralsInScope(ctx, input.ids);
  let revoked = { users: 0, coins: 0 };
  await ctx.db.$transaction(
    async (tx) => {
      for (const id of input.ids) {
        const m = await tx.mural.findUnique({
          where: { id },
          select: { status: true, rejectReason: true },
        });
        if (!m) continue;
        const wasFraud = m.status === "REJECTED" && m.rejectReason === "FRAUD";
        const toFraud = input.status === "REJECTED" && input.reason === "FRAUD";
        // Both move fans' coins: an admin's to do.
        if ((wasFraud || toFraud) && !by.movesCoins)
          throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
            message: "Only an admin can change a mural rejected as fraud",
          });
        if (wasFraud && !toFraud) await restore(tx, id);
        if (toFraud && !wasFraud) {
          const r = await revoke(tx, id);
          revoked = {
            users: revoked.users + r.users,
            coins: revoked.coins + r.coins,
          };
        }
        await tx.mural.update({
          where: { id },
          data: {
            status: input.status,
            rejectReason: input.status === "REJECTED" ? input.reason : null,
            decidedAt: input.status === "PENDING" ? null : new Date(),
            decidedById: input.status === "PENDING" ? null : by.userId,
          },
        });
      }
    },
    { timeout: 30_000 },
  );
  return { revoked };
}

export const editMuralSchema = z.object({
  id: z.string(),
  // "" clears it back to the auto title / no artist.
  title: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .transform((v) => (v === "" ? null : v)),
  artist: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .transform((v) => (v === "" ? null : v)),
  coverUrl: z.url().optional(),
});

export async function editMural(ctx: MuralCtx, input: z.output<typeof editMuralSchema>) {
  await assertMuralsInScope(ctx, [input.id]);
  if (input.coverUrl) {
    // The cover must be one of this mural's own keyframes.
    const owns = await ctx.db.muralScan.findFirst({
      where: { muralId: input.id, keyframes: { has: input.coverUrl } },
      select: { id: true },
    });
    if (!owns)
      throw new AppError(ErrorCodes.VALIDATION_FAILED, {
        message: "Pick a photo from this mural's scans",
      });
  }
  return ctx.db.mural.update({
    where: { id: input.id },
    data: {
      title: input.title,
      artist: input.artist,
      ...(input.coverUrl ? { coverUrl: input.coverUrl } : {}),
    },
  });
}
