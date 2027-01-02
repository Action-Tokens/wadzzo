import { z } from "zod";

import { createTRPCRouter, creatorProcedure } from "../../trpc";
import {
  cancelCreateItem,
  confirmCreateItem,
  createItem,
  createItemPaidByPlatform,
  platformPayer,
  quoteCreateItem,
} from "../../server/stellar/creator-items";
import { AppError, ErrorCodes } from "@wadzzo/errors";

import { MAX_ROYALTY, checkedItem, createInput, name } from "../../server/stellar/item-for-brand";

/** A brand's own items: create (lazy mint), confirm the creation transaction, edit. */
export const itemRouter = createTRPCRouter({
  quote: creatorProcedure
    .input(
      z.object({
        code: z.string().trim().max(12),
        mintNow: z.number().int().nonnegative(),
        limit: z.number().int().positive().nullable(),
      }),
    )
    .query(({ ctx, input }) =>
      quoteCreateItem(ctx.db, ctx.session.user.id, input, ctx.acting ? platformPayer() : undefined),
    ),

  create: creatorProcedure.input(createInput).mutation(async ({ ctx, input }) => {
    const item = await checkedItem(ctx, input);
    // An admin's page acting for the brand: the platform pays, there is nothing to sign.
    if (ctx.acting?.actorId) {
      const made = await createItemPaidByPlatform(ctx, item, { actorId: ctx.acting.actorId });
      return { assetId: made.assetId, txId: null, xdr: null };
    }
    return createItem(ctx, item);
  }),

  confirm: creatorProcedure
    .input(z.object({ txId: z.string() }))
    .mutation(({ ctx, input }) => confirmCreateItem(ctx.db, ctx.session.user.id, input.txId)),

  cancel: creatorProcedure
    .input(z.object({ txId: z.string() }))
    .mutation(({ ctx, input }) => cancelCreateItem(ctx.db, ctx.session.user.id, input.txId)),

  /**
   * Edit an item the brand created: display details, the price of its own
   * listing, supply (never below copies already minted) and royalty (future
   * resales).
   */
  update: creatorProcedure
    .input(
      z.object({
        assetId: z.number().int(),
        name,
        description: z.string().trim().max(2000),
        thumbnail: z.url(),
        price: z.number().nonnegative(),
        priceUSD: z.number().nonnegative(),
        limit: z.number().int().positive().nullable(),
        royaltyPercent: z.number().min(0).max(MAX_ROYALTY),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const creatorId = ctx.session.user.id;
      const asset = await ctx.db.asset.findFirst({
        where: { id: input.assetId, creatorId },
        select: { id: true, mintedCount: true },
      });
      if (!asset) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Item not found" });
      if (input.limit != null && input.limit < asset.mintedCount) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: `${asset.mintedCount} copies already exist, so the supply can't go below that.`,
        });
      }
      await ctx.db.$transaction([
        ctx.db.asset.update({
          where: { id: asset.id },
          data: {
            name: input.name,
            description: input.description,
            thumbnail: input.thumbnail,
            limit: input.limit,
            royaltyPercent: input.royaltyPercent,
          },
        }),
        ctx.db.marketAsset.updateMany({
          where: { assetId: asset.id, placerId: creatorId },
          data: { price: input.price, priceUSD: input.priceUSD },
        }),
      ]);
    }),

  /** One of my items, for the edit page. */
  get: creatorProcedure
    .input(z.object({ assetId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const creatorId = ctx.session.user.id;
      const asset = await ctx.db.asset.findFirst({
        where: { id: input.assetId, creatorId },
        select: {
          id: true,
          name: true,
          description: true,
          code: true,
          thumbnail: true,
          mediaType: true,
          limit: true,
          mintedCount: true,
          royaltyPercent: true,
          privacy: true,
          tier: { select: { name: true } },
          marketItems: {
            where: { placerId: creatorId },
            select: { id: true, price: true, priceUSD: true },
            take: 1,
          },
        },
      });
      if (!asset) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Item not found" });
      const { marketItems, ...rest } = asset;
      return { ...rest, listing: marketItems[0] ?? null };
    }),
});
