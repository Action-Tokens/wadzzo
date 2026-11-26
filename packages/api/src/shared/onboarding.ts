import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import type { db } from "@wadzzo/db/server";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { platformBranding } from "@wadzzo/platform/branding";
import { isOwnS3Url, signImageUpload } from "@wadzzo/storage";
import { truncateMiddle } from "@wadzzo/utils/string";
import { CUSTODIAL_WALLET_TYPES, WalletType } from "@wadzzo/wallet/shared";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "../trpc";
import { escapeHtml, sendRequiredEmail } from "./email/mailer";

/**
 * ── Onboarding ─────────────────────────────────────────────────────────────
 *
 * Backs the onboarding window on the web and in the mobile app:
 *
 *   Apple "Hide My Email" accounts (app and web): confirm a real email.
 *     Blocking: a relay address can't be reached, so the account can't be
 *     used until one is confirmed (`contactEmail`).
 *   In the app, every account once: photo + name, skippable. Skipping counts
 *     as finishing; `User.onboardedAt` is set either way (on any app), so it
 *     never opens again.
 *   Finishing or skipping records the terms (the line on the first screen).
 *
 * No usernames: names are free text and can repeat.
 *
 * Apple's Hide My Email address stays the account's `email` (the custodial
 * wallet is keyed by it); the real one goes in `contactEmail`. When the real
 * email already has an account, the hidden address becomes an `EmailAlias`
 * of it, so every later Apple sign-in lands in that account.
 */

/** Bump when the terms change; everyone accepts the new version once. */
export const TERMS_VERSION = "2026-11-26";

const CODE_TTL_MS = 10 * 60_000;
const CODE_MAX_ATTEMPTS = 5;
const CODES_PER_HOUR = 5;
/** How long after confirming the code "continue as that account" still works. */
const VERIFIED_WINDOW_MS = 30 * 60_000;

export const isPrivateRelay = (email?: string | null) =>
  !!email && /@privaterelay\.appleid\.com$/i.test(email);

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const hashCode = (userId: string, email: string, code: string) =>
  createHash("sha256").update(`${userId}:${email}:${code}`).digest("hex");

const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * A wallet-made name (`GABC...WXYZ`, or the older `GAB...XYZ`) isn't a real
 * name, so the profile step starts empty for it. A name taken from the email
 * ("sam.lee") is kept as the starting value.
 */
const realName = (id: string, name: string | null) =>
  name && name !== truncateMiddle(id) && name !== truncateMiddle(id, 4, 4) ? name : null;

export type OnboardingSurface = "app" | "web";
const surfaceInput = z.enum(["app", "web"]).default("web");

const methodOf = (walletType: string): "google" | "email" | "apple" | "wallet" => {
  switch (walletType as WalletType) {
    case WalletType.google:
    case WalletType.facebook:
      return "google";
    case WalletType.emailPass:
      return "email";
    case WalletType.apple:
      return "apple";
    default:
      return "wallet";
  }
};

type Db = typeof db;

/** A Hide My Email Apple account that hasn't confirmed a real email yet. */
const needsContactEmail = (
  walletType: string,
  user: { email: string | null; contactEmail: string | null },
) => methodOf(walletType) === "apple" && isPrivateRelay(user.email) && !user.contactEmail;

/**
 * A unique-index clash on `User.<field>`. With the pg driver adapter the
 * index name is in the message (`User_contactEmail_key`), not in `meta.target`.
 */
const isUniqueClash = (e: unknown, field: string) => {
  // By code, not `instanceof`: the client that throws can be a different
  // copy of Prisma's runtime than the `Prisma` namespace imported here.
  const err = e as { code?: unknown; message?: unknown; meta?: { target?: unknown } } | null;
  if (err?.code !== "P2002") return false;
  const index = `User_${field}_key`;
  const target = err.meta?.target;
  return (
    (typeof err.message === "string" && err.message.includes(index)) ||
    (Array.isArray(target) ? target.includes(field) : target === index)
  );
};

function codeEmail(code: string) {
  const name = platformBranding.name;
  return {
    subject: `${code} is your ${name} code`,
    text: [
      `Your ${name} code is ${code}.`,
      "",
      "Enter it in the app to confirm this email. It works for 10 minutes.",
      "If you didn't ask for it, you can ignore this email.",
    ].join("\n"),
    html: `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f4f6f4;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#0b1410">
<div style="max-width:440px;margin:0 auto;background:#fff;border-radius:20px;padding:32px;text-align:center">
<p style="margin:0 0 8px;font-size:13px;letter-spacing:3px;text-transform:uppercase;color:#1a9b5c;font-weight:700">${escapeHtml(name)}</p>
<h1 style="margin:0 0 20px;font-size:20px">Confirm your email</h1>
<p style="margin:0 0 8px;font-size:38px;letter-spacing:10px;font-weight:800;font-family:Menlo,monospace">${escapeHtml(code)}</p>
<p style="margin:16px 0 0;font-size:14px;line-height:21px;color:#55605a">Enter this code in the app. It works for 10 minutes.<br>If you didn't ask for it, you can ignore this email.</p>
</div></body></html>`,
  };
}

/** The verified code for `email` this user may still act on, if any. */
async function verifiedCode(db: Db, userId: string) {
  return db.emailCode.findFirst({
    where: { userId, verifiedAt: { gte: new Date(Date.now() - VERIFIED_WINDOW_MS) } },
    orderBy: { verifiedAt: "desc" },
  });
}

/** The other account that owns `email`, either as its login email or its confirmed email. */
/**
 * Whether an account has anything of its own: collected pins, items, coins,
 * rewards, purchases, bounty wins, or a brand. Joining a Hide My Email login
 * to another account leaves its own account behind, so one that has any of
 * this can't be joined (nothing gets stranded).
 */
async function hasOwnItems(db: Db, userId: string) {
  const found = await Promise.all([
    db.locationConsumer.findFirst({ where: { userId }, select: { id: true } }),
    db.user_Asset.findFirst({ where: { userId }, select: { userId: true } }),
    db.coinBalance.findFirst({ where: { userId, balance: { gt: 0 } }, select: { userId: true } }),
    db.redeemConsumer.findFirst({ where: { userId }, select: { userId: true } }),
    db.assetTransaction.findFirst({ where: { buyerId: userId }, select: { id: true } }),
    db.bountyWinner.findFirst({ where: { userId }, select: { userId: true } }),
    db.creator.findUnique({ where: { id: userId }, select: { id: true } }),
  ]);
  return found.some(Boolean);
}

const HAS_ITEMS_MESSAGE =
  "That email already has an account, but this Apple login has its own collection, so the two can’t be joined. Use a different email, or contact support to move your items.";

async function accountForEmail(db: Db, email: string, exceptUserId: string) {
  return db.user.findFirst({
    where: {
      id: { not: exceptUserId },
      AND: [
        {
          OR: [
            { email: { equals: email, mode: "insensitive" } },
            { contactEmail: { equals: email, mode: "insensitive" } },
          ],
        },
        // Only accounts whose keys the server holds: an Apple login joined to
        // a browser-wallet account couldn't sign anything.
        {
          OR: [
            { firstSignUpMethod: null },
            { firstSignUpMethod: { in: [...CUSTODIAL_WALLET_TYPES] } },
          ],
        },
      ],
    },
    select: { id: true, name: true, image: true, email: true },
  });
}

export const onboardingRouter = createTRPCRouter({
  /**
   * Whether the window shows, and which steps. `surface`: "app" for the
   * mobile app (it also gets the profile step once), "web" for the websites.
   */
  state: protectedProcedure
    .input(z.object({ surface: surfaceInput }).nullish())
    .query(async ({ ctx, input }) => {
      const surface: OnboardingSurface = input?.surface ?? "web";
      const { id, walletType } = ctx.session.user;
      const user = await ctx.db.user.findUnique({
        where: { id },
        select: { name: true, email: true, contactEmail: true, image: true, onboardedAt: true },
      });
      if (!user) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "User not found" });

      const needsRealEmail = needsContactEmail(walletType, user);
      const profileStep = surface === "app" && !user.onboardedAt;
      return {
        needed: needsRealEmail || profileStep,
        termsVersion: TERMS_VERSION,
        account: {
          method: methodOf(walletType),
          /** The sign-in email (the hidden Apple one for Hide My Email). */
          email: user.email,
          name: realName(id, user.name),
          image: user.image,
          needsRealEmail,
          profileStep,
        },
      };
    }),

  /** Name and photo, both optional (null clears). Names can repeat. */
  saveProfile: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(100).nullable().optional(),
        image: z.url().nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.image && !isOwnS3Url(input.image)) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "Images must be uploaded through the app",
        });
      }
      await ctx.db.user.update({
        where: { id: ctx.session.user.id },
        data: { name: input.name ?? undefined, image: input.image },
      });
      return { ok: true };
    }),

  /** A presigned upload for the profile photo or cover (the web; the app uses `/uploads/sign`). */
  imageUploadUrl: protectedProcedure
    .input(
      z.object({
        fileName: z.string().max(255),
        fileType: z.string().regex(/^image\//, "Only images can be used here"),
        fileSize: z
          .number()
          .int()
          .positive()
          .max(20 * 1024 * 1024),
        checksum: z.string().max(100),
      }),
    )
    .mutation(({ input }) => signImageUpload(input)),

  /** Emails a 6-digit code to confirm a real email (for Hide My Email accounts). */
  sendEmailCode: protectedProcedure
    .input(z.object({ email: z.email().max(254) }))
    .mutation(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      const email = normalizeEmail(input.email);
      if (isPrivateRelay(email)) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "Use your real email, not the hidden Apple one.",
        });
      }
      const recent = await ctx.db.emailCode.count({
        where: { userId: me, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
      });
      if (recent >= CODES_PER_HOUR) {
        throw new AppError(ErrorCodes.RATE_LIMITED, {
          message: "Too many codes. Try again in an hour.",
        });
      }

      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      // Only the newest code works.
      await ctx.db.emailCode.deleteMany({ where: { userId: me, verifiedAt: null } });
      const row = await ctx.db.emailCode.create({
        data: {
          userId: me,
          email,
          codeHash: hashCode(me, email, code),
          expiresAt: new Date(Date.now() + CODE_TTL_MS),
        },
      });
      try {
        await sendRequiredEmail({ to: email, fromName: platformBranding.name, ...codeEmail(code) });
      } catch (e) {
        // Never sent: it mustn't count against the hourly limit.
        await ctx.db.emailCode.delete({ where: { id: row.id } });
        throw e;
      }
      return { sent: true };
    }),

  /**
   * Checks the code. A free email is saved as the account's confirmed email;
   * one that already has an account returns that account, to continue into.
   */
  verifyEmailCode: protectedProcedure
    .input(
      z.object({
        email: z.email().max(254),
        code: z
          .string()
          .trim()
          .regex(/^\d{6}$/),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      const email = normalizeEmail(input.email);
      const pending = await ctx.db.emailCode.findFirst({
        where: { userId: me, email, verifiedAt: null },
        orderBy: { createdAt: "desc" },
      });
      if (!pending || pending.expiresAt < new Date()) {
        throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
          message: "That code has expired. Send a new one.",
        });
      }
      if (pending.attempts >= CODE_MAX_ATTEMPTS) {
        throw new AppError(ErrorCodes.RATE_LIMITED, {
          message: "Too many tries. Send a new code.",
        });
      }
      if (!sameHash(pending.codeHash, hashCode(me, email, input.code))) {
        await ctx.db.emailCode.update({
          where: { id: pending.id },
          data: { attempts: { increment: 1 } },
        });
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "That code isn't right" });
      }
      await ctx.db.emailCode.update({
        where: { id: pending.id },
        data: { verifiedAt: new Date() },
      });

      const existing = await accountForEmail(ctx.db, email, me);
      if (existing) {
        if (await hasOwnItems(ctx.db, me)) {
          throw new AppError(ErrorCodes.RESOURCE_CONFLICT, { message: HAS_ITEMS_MESSAGE });
        }
        return {
          kind: "existing" as const,
          account: {
            // Its real name, else what a new account would be called now
            // (email before the @, or the wallet's first 4…last 4).
            name:
              realName(existing.id, existing.name) ??
              (existing.email?.split("@")[0] ? existing.email.split("@")[0] : null) ??
              truncateMiddle(existing.id, 4, 4),
            image: existing.image,
            wallet: existing.id,
          },
        };
      }
      try {
        await ctx.db.user.update({ where: { id: me }, data: { contactEmail: email } });
      } catch (e) {
        if (isUniqueClash(e, "contactEmail")) {
          throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
            message: "That email was just confirmed on another account.",
          });
        }
        throw e;
      }
      return { kind: "confirmed" as const };
    }),

  /**
   * After `verifyEmailCode` found an account: this Apple login (its hidden
   * email) signs in to that account from now on. Returns that account, so the
   * caller can start a session for it; this login's own account (always
   * empty: one with items can't be joined) is left as it is.
   */
  continueAsExisting: protectedProcedure.mutation(async ({ ctx }) => {
    const me = ctx.session.user.id;
    const self = await ctx.db.user.findUnique({ where: { id: me }, select: { email: true } });
    const relay = self?.email ? normalizeEmail(self.email) : null;
    if (!relay || !isPrivateRelay(relay)) {
      throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
        message: "Only a hidden Apple email can be joined to another account.",
      });
    }
    const confirmed = await verifiedCode(ctx.db, me);
    if (!confirmed) {
      throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
        message: "Confirm the email again first.",
      });
    }
    const target = await accountForEmail(ctx.db, confirmed.email, me);
    if (!target?.email) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
        message: "That account isn't there any more.",
      });
    }
    // Checked again here: the join must never strand this login's own items.
    if (await hasOwnItems(ctx.db, me)) {
      throw new AppError(ErrorCodes.RESOURCE_CONFLICT, { message: HAS_ITEMS_MESSAGE });
    }
    await ctx.db.emailAlias.upsert({
      where: { email: relay },
      create: { email: relay, userId: target.id },
      update: { userId: target.id },
    });
    await ctx.db.emailCode.deleteMany({ where: { userId: me } });
    return {
      id: target.id,
      name: target.name,
      email: target.email,
      image: target.image,
    };
  }),

  /**
   * Closes the window for good (finished or skipped) and records the current
   * terms. Skipping counts as finishing. A Hide My Email account can't do
   * either until it has confirmed a real email.
   */
  finish: protectedProcedure
    .input(z.object({ surface: surfaceInput, skipped: z.boolean().default(false) }))
    .mutation(async ({ ctx, input }) => {
      const { id: me, walletType } = ctx.session.user;
      const user = await ctx.db.user.findUnique({
        where: { id: me },
        select: { email: true, contactEmail: true },
      });
      if (!user) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "User not found" });
      if (needsContactEmail(walletType, user)) {
        throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
          message: "Confirm your email first.",
        });
      }
      const now = new Date();
      await ctx.db.user.update({
        where: { id: me },
        data: {
          termsAcceptedAt: now,
          termsVersion: TERMS_VERSION,
          // Done for good, wherever it was finished or skipped: the window
          // never opens again on any app.
          onboardedAt: now,
        },
      });
      return { ok: true, skipped: input.skipped, termsVersion: TERMS_VERSION };
    }),
});
