import { z } from "zod";

import { MediaType } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { BADWORDS } from "@wadzzo/schemas/banned-word";

import { createItemPaidByPlatform, type createItem } from "./creator-items";

/*
 * A brand's new store item: its input and checks (fan.item.create), and the same item made by an
 * admin acting for the brand with the platform paying (docs/assistant). Kept out of the router so
 * the assistant's server code can use it without loading tRPC.
 */

export const MAX_ROYALTY = 50;

export const code = z
  .string()
  .trim()
  .min(4, { message: "4–12 letters" })
  .max(12, { message: "4–12 letters" })
  .regex(/^[a-zA-Z]+$/, { message: "Letters only (A–Z)" });

export const name = z
  .string()
  .trim()
  .min(1, { message: "Give it a name" })
  .max(60)
  .refine((v) => !BADWORDS.some((w) => v.toLowerCase().includes(w)), {
    message: "That name isn't allowed",
  });

/**
 * Who can see / buy it in the store: everyone, followers, or a membership tier. "notForSale" is a
 * hunt reward made in the hunt's reward step: only finishing the hunt gives it.
 */
const access = z.union([
  z.literal("public"),
  z.literal("private"),
  z.literal("notForSale"),
  z.string().regex(/^\d+$/),
]);

export const createInput = z.object({
  name,
  description: z.string().trim().max(2000).default(""),
  code,
  mediaType: z.enum(MediaType),
  mediaUrl: z.url({ message: "Upload the content" }),
  thumbnail: z.url({ message: "Upload a thumbnail" }),
  price: z.number().nonnegative(),
  priceUSD: z.number().nonnegative(),
  /** null = open edition */
  limit: z.number().int().positive().nullable(),
  royaltyPercent: z.number().min(0).max(MAX_ROYALTY),
  /** copies minted into the creator's storage now; 0 = all minted on demand */
  mintNow: z.number().int().nonnegative(),
  access,
});

type ItemCtx = Parameters<typeof createItem>[0];

/** The brand's (`ctx`'s) new item, checked: within the supply, and only its own tiers. */
export async function checkedItem(ctx: ItemCtx, input: z.infer<typeof createInput>) {
  if (input.limit != null && input.mintNow > input.limit)
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: "You can't mint more than the supply.",
    });
  if (input.access !== "public" && input.access !== "private" && input.access !== "notForSale") {
    const tier = await ctx.db.subscription.findFirst({
      where: { id: Number(input.access), creatorId: ctx.session.user.id },
      select: { id: true },
    });
    if (!tier)
      throw new AppError(ErrorCodes.VALIDATION_FAILED, {
        message: "Pick one of your own tiers.",
      });
  }
  const { access: a, ...rest } = input;
  return { ...rest, ...privacyOf(a) };
}

/**
 * `fan.item.create` for an admin acting for a brand (docs/assistant): `ctx` runs as the brand,
 * the same checks, and the platform pays (createItemPaidByPlatform). `actorId`: the admin.
 */
export async function createItemForBrand(ctx: ItemCtx, raw: unknown, by: { actorId: string }) {
  const input = createInput.parse(raw);
  return createItemPaidByPlatform(ctx, await checkedItem(ctx, input), by);
}

const privacyOf = (a: z.infer<typeof access>) =>
  a === "public"
    ? { privacy: "PUBLIC" as const }
    : a === "private"
      ? { privacy: "PRIVATE" as const }
      : a === "notForSale"
        ? { privacy: "NOT_FOR_SALE" as const }
        : { privacy: "TIER" as const, tierId: Number(a) };
