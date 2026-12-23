import { ItemPrivacy, MediaType } from "@wadzzo/db";
import { z } from "zod";

import { ExtraSongInfo, NftFormSchema } from "@wadzzo/schemas/asset";
export { ExtraSongInfo, NftFormSchema };
import { AccountSchema } from "@wadzzo/schemas/stellar-account";
import { StellarAccount } from "@wadzzo/stellar/account";
import {
  GetPageAssetBuyXDRInPlatform,
  GetPageAssetBuyXDRInXLM,
} from "../../lib/stellar/marketplace/transactions/page-asset-sell";

import {
  createTRPCRouter,
  creatorProcedure,
  protectedProcedure,
  publicProcedure,
} from "../../trpc";
import { BADWORDS } from "@wadzzo/schemas/banned-word";
import { assertOwnerOrAdmin } from "../../access";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { horizonServer } from "@wadzzo/wallet/stellar";
export const updateAssetFormShema = z.object({
  assetId: z.number(),
  price: z.number().nonnegative(),
  priceUSD: z.number().nonnegative(),
});
// Remove the pageAsset reference from the schema
export const SellPageAssetSchema = z.object({
  title: z
    .string()
    .refine(
      (value) => {
        return !BADWORDS.some((word) => value.toLowerCase().includes(word.toLowerCase()));
      },
      {
        message: "Title contains banned words.",
      },
    )
    .optional(),
  description: z.string().optional(),
  amountToSell: z
    .number({
      error: (issue) =>
        issue.input === undefined
          ? "Amount to sell must be entered as a number"
          : "Amount to sell must be entered as a number",
    })
    .int({ message: "Amount must be a whole number" })
    .positive({ message: "Amount must be greater than 0" }),
  price: z
    .number({
      error: (issue) =>
        issue.input === undefined
          ? "Price must be entered as a number"
          : "Price must be entered as a number",
    })
    .positive({ message: "Price must be greater than 0" }),
  priceUSD: z
    .number({
      error: (issue) =>
        issue.input === undefined
          ? "USD price must be entered as a number"
          : "USD price must be entered as a number",
    })
    .positive({ message: "USD price must be greater than 0" })
    .default(1),
  priceXLM: z
    .number({
      error: (issue) =>
        issue.input === undefined
          ? "XLM price must be entered as a number"
          : "XLM price must be entered as a number",
    })
    .nonnegative({ message: "XLM price cannot be negative" })
    .default(0),
});

type SellPageAssetFormData = z.infer<typeof SellPageAssetSchema>;
export const shopRouter = createTRPCRouter({
  createAsset: protectedProcedure.input(NftFormSchema).mutation(async ({ ctx, input }) => {
    const {
      code,
      coverImgUrl,
      description,

      mediaType,
      mediaUrl,
      name,
      price,
      issuer,
      limit,
      tier,
      priceUSD,
      isAdmin,
    } = input;

    if (issuer) {
      const userId = ctx.session.user.id;
      const creatorId = isAdmin ? undefined : userId; // for admin creator and placer id is undefined
      const nftType = isAdmin ? "ADMIN" : "FAN";

      let tierId: number | undefined;
      let privacy: ItemPrivacy = ItemPrivacy.PUBLIC;

      if (!tier) {
        privacy = ItemPrivacy.PUBLIC;
      } else if (tier == "public") {
        privacy = ItemPrivacy.PUBLIC;
      } else if (tier == "private") {
        privacy = ItemPrivacy.PRIVATE;
      } else {
        tierId = Number(tier);
        privacy = ItemPrivacy.TIER;
      }

      // console.log("mediaType", mediaType, mediaUrl);

      return await ctx.db.asset.create({
        data: {
          code,
          issuer: issuer.publicKey,
          issuerPrivate: issuer.secretKey,
          platformId: ctx.platform.id,
          name,
          mediaType,
          mediaUrl,
          marketItems: {
            create: {
              price,
              priceUSD,
              placerId: creatorId,
              platformId: ctx.platform.id,
              type: nftType,
              privacy: privacy,
            },
          },
          description,
          thumbnail: coverImgUrl,
          creatorId,
          limit,
          tierId,
          privacy: privacy,
        },
      });
    }
  }),

  updateAsset: protectedProcedure.input(updateAssetFormShema).mutation(async ({ ctx, input }) => {
    const { assetId, price, priceUSD } = input;
    // Only the brand that listed it (or an admin) can reprice it.
    const listing = await ctx.db.marketAsset.findUnique({
      where: { id: assetId },
      select: { placerId: true, asset: { select: { creatorId: true } } },
    });
    if (!listing)
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Store item not found" });
    await assertOwnerOrAdmin(ctx, listing.placerId, listing.asset.creatorId);
    return await ctx.db.marketAsset.update({
      where: { id: assetId },
      data: { price, priceUSD },
    });
  }),

  deleteAsset: protectedProcedure // fix the logic
    .input(z.number())
    .mutation(async ({ ctx, input }) => {
      const asset = await ctx.db.asset.findUnique({
        where: { id: input },
        select: { creatorId: true },
      });
      if (!asset) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Asset not found" });
      await assertOwnerOrAdmin(ctx, asset.creatorId);
      return await ctx.db.asset.delete({
        where: { id: input },
      });
    }),

  // search: publicProcedure
  //   .input(
  //     z.object({
  //       limit: z.number(),
  //       // cursor is a reference to the last item in the previous batch
  //       // it's used to fetch the next batch
  //       cursor: z.number().nullish(),
  //       skip: z.number().optional(),
  //       searchInput: z.string(),
  //     }),
  //   )
  //   .query(async ({ input, ctx }) => {
  //     const { limit, skip, cursor, searchInput } = input;
  //     const items = await ctx.db.shopAsset.findMany({
  //       take: limit + 1,
  //       skip: skip,
  //       cursor: cursor ? { id: cursor } : undefined,
  //       where: {
  //         OR: [
  //           {
  //             name: {
  //               contains: searchInput,
  //               mode: "insensitive",
  //             },
  //           },
  //           {
  //             description: {
  //               contains: searchInput,
  //               mode: "insensitive",
  //             },
  //           },
  //           {
  //             asset: {
  //               code: {
  //                 contains: searchInput,
  //                 mode: "insensitive",
  //               },
  //               issuer: {
  //                 contains: searchInput,
  //                 mode: "insensitive",
  //               },
  //             },
  //           },
  //         ],
  //       },
  //       include: { asset: { select: { code: true, issuer: true } } },
  //     });

  //     let nextCursor: typeof cursor | undefined = undefined;
  //     if (items.length > limit) {
  //       const nextItem = items.pop(); // return the last item from the array
  //       nextCursor = nextItem?.id;
  //     }

  //     return {
  //       items,
  //       nextCursor,
  //     };
  //   }),

  buyAsset: protectedProcedure
    .input(z.object({ shopAssetId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const { shopAssetId } = input;
      // return await ctx.db..create({
      //   data: {
      //     userId: ctx.session.user.id,
      //     shopAssetId: shopAssetId,
      //   },
      // });
    }),

  // getAllPopularAsset: publicProcedure
  //   .input(
  //     z.object({
  //       limit: z.number(),
  //       // cursor is a reference to the last item in the previous batch
  //       // it's used to fetch the next batch
  //       cursor: z.number().nullish(),
  //       skip: z.number().optional(),
  //     }),
  //   )
  //   .query(async ({ input, ctx }) => {
  //     const { limit, skip, cursor } = input;
  //     const items = await ctx.db.shopAsset.findMany({
  //       take: limit + 1,
  //       skip: skip,
  //       cursor: cursor ? { id: cursor } : undefined,
  //       orderBy: { UserShopAsset: { _count: "desc" } },
  //       include: { asset: { select: { code: true, issuer: true } } },
  //     });

  //     let nextCursor: typeof cursor | undefined = undefined;
  //     if (items.length > limit) {
  //       const nextItem = items.pop(); // return the last item from the array
  //       nextCursor = nextItem?.id;
  //     }

  //     return {
  //       items,
  //       nextCursor,
  //     };
  //   }),

  // getUserShopAsset: protectedProcedure.query(async ({ ctx }) => {
  //   return await ctx.db.userShopAsset.findMany({
  //     where: { userId: ctx.session.user.id },
  //     include: {
  //       shopAsset: {
  //         include: { asset: { select: { code: true, issuer: true } } },
  //       },
  //     },
  //   });
  // }),

  myAssets: creatorProcedure.query(async ({ ctx }) => {
    const shopAsset = await ctx.db.asset.findMany({
      where: { creatorId: ctx.session.user.id },
      // `limit`: copies that may ever exist (null = no cap), for a hunt reward's claim limit.
      select: { code: true, issuer: true, thumbnail: true, id: true, limit: true },
    });

    const pageAsset = await ctx.db.creatorPageAsset.findUnique({
      where: { creatorId: ctx.session.user.id },
      select: { code: true, issuer: true, creatorId: true, thumbnail: true },
    });

    let customPageAsset = {
      code: "",
      issuer: "",
      creatorId: ctx.session.user.id,
      thumbnail: "",
    };

    if (!pageAsset) {
      const customPageAssetCodeIssuer = await ctx.db.creator.findUnique({
        where: { id: ctx.session.user.id },
        select: { customPageAssetCodeIssuer: true },
      });
      if (customPageAssetCodeIssuer) {
        if (customPageAssetCodeIssuer.customPageAssetCodeIssuer) {
          const [code, issuer] = customPageAssetCodeIssuer.customPageAssetCodeIssuer.split("-");
          if (code && issuer) {
            customPageAsset = {
              code,
              issuer,
              creatorId: ctx.session.user.id,
              thumbnail: "",
            };
          }
        }
      }
    }

    return { shopAsset, pageAsset: pageAsset ?? customPageAsset };
  }),
  getCreatorPageAsset: creatorProcedure
    .input(
      z.object({
        creatorId: z.string(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { creatorId } = input;
      const creator = await ctx.db.creator.findUnique({
        where: { id: creatorId },
        select: { customPageAssetCodeIssuer: true },
      });
      if (!creator) {
        return null;
      }
      const shopAsset = await ctx.db.asset.findMany({
        where: { creatorId: creatorId },
        select: { code: true, issuer: true, thumbnail: true, id: true },
      });

      const pageAsset = await ctx.db.creatorPageAsset.findUnique({
        where: { creatorId: creatorId },
        select: { code: true, issuer: true, creatorId: true, thumbnail: true },
      });

      let customPageAsset = {
        code: "",
        issuer: "",
        creatorId: creatorId,
        thumbnail: "",
      };

      if (!pageAsset) {
        const customPageAssetCodeIssuer = await ctx.db.creator.findUnique({
          where: { id: creatorId },
          select: { customPageAssetCodeIssuer: true },
        });
        if (customPageAssetCodeIssuer) {
          if (customPageAssetCodeIssuer.customPageAssetCodeIssuer) {
            const [code, issuer] = customPageAssetCodeIssuer.customPageAssetCodeIssuer.split("-");
            if (code && issuer) {
              customPageAsset = {
                code,
                issuer,
                creatorId: creatorId,
                thumbnail: "",
              };
            }
          }
        }
      }

      return { shopAsset, pageAsset: pageAsset ?? customPageAsset };
    }),
  getCreatorAsset: protectedProcedure
    .input(z.object({ creatorId: z.string() }))
    .query(async ({ input, ctx }) => {
      const { creatorId } = input;
      return await ctx.db.creatorPageAsset.findUnique({
        where: { creatorId: creatorId },
        select: { code: true, issuer: true },
      });
    }),

  getAssetBalance: protectedProcedure
    .input(
      z.object({
        code: z.string(),
        issuer: z.string(),
        creatorId: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const { code, issuer } = input;
      const creator = await ctx.db.creator.findUnique({
        where: { id: input.creatorId },
        select: { storagePub: true },
      });

      if (!creator) {
        return 0;
      }

      console.log("creator", creator);
      const server = horizonServer();
      const account = await server.loadAccount(creator.storagePub);
      console.log("Code, issuer", code, issuer);
      const tokens = (await StellarAccount.loadOrThrow(creator.storagePub)).tokenBalance(
        code,
        issuer,
      );
      console.log("Balances.............:", tokens);

      if (tokens) {
        return tokens;
      }
      return 0;
    }),
  sellPageAsset: creatorProcedure.input(SellPageAssetSchema).mutation(async ({ ctx, input }) => {
    const { title, description, amountToSell, price, priceUSD, priceXLM } = input;
    const creatorId = ctx.session.user.id;

    return await ctx.db.sellPageAsset.create({
      data: {
        title: title ?? "",
        description,
        amountToSell,
        price,
        priceUSD,
        priceXLM,
        placerId: creatorId,
      },
    });
  }),
  /** One of the brand's own page-asset listings, for its edit page. */
  getMySellPageAsset: creatorProcedure.input(z.number()).query(async ({ ctx, input }) => {
    const listing = await ctx.db.sellPageAsset.findFirst({
      where: { id: input, placerId: ctx.session.user.id },
    });
    if (!listing)
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Listing not found" });
    return listing;
  }),
  /** One store item the brand listed (or any, for admins), for its edit page. */
  getMyMarketAsset: protectedProcedure.input(z.number()).query(async ({ ctx, input }) => {
    const item = await ctx.db.marketAsset.findUnique({
      where: { id: input },
      select: {
        id: true,
        price: true,
        priceUSD: true,
        placerId: true,
        createdAt: true,
        asset: {
          select: {
            id: true,
            name: true,
            description: true,
            code: true,
            issuer: true,
            mediaType: true,
            mediaUrl: true,
            thumbnail: true,
            limit: true,
            privacy: true,
            creatorId: true,
            mintedCount: true,
            royaltyPercent: true,
            tier: { select: { name: true } },
          },
        },
      },
    });
    if (!item)
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Store item not found" });
    await assertOwnerOrAdmin(ctx, item.placerId, item.asset.creatorId);
    return item;
  }),
  getMyAssets: creatorProcedure.query(async ({ ctx }) => {
    const creatorId = ctx.session.user.id;
    return await ctx.db.sellPageAsset.findMany({
      where: { placerId: creatorId },
    });
  }),
  deleteSoldPageAsset: creatorProcedure
    .input(
      z.object({
        id: z.number({
          error: (issue) =>
            issue.input === undefined ? "Sell Pageasset id must be needed" : undefined,
        }),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Only the brand that listed it.
      const findSoldPageAsset = await ctx.db.sellPageAsset.findFirst({
        where: {
          id: input.id,
          placerId: ctx.session.user.id,
        },
      });
      if (!findSoldPageAsset) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "Sell Pageasset not found",
        });
      }
      return await ctx.db.sellPageAsset.delete({
        where: {
          id: input.id,
        },
      });
    }),
  updateSellPageAsset: creatorProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().optional(),
        description: z.string().optional(),
        amountToSell: z.number().optional(),
        price: z.number().optional(),
        priceUSD: z.number().optional(),
        priceXLM: z.number().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { title, description, amountToSell, price, priceUSD, priceXLM } = input;
      const creatorId = ctx.session.user.id;

      // Only the brand that listed it can change it.
      return await ctx.db.sellPageAsset.update({
        where: { id: input.id, placerId: creatorId },
        data: {
          title,
          description,
          amountToSell,
          price,
          priceUSD,
          priceXLM,
        },
      });
    }),
  getAllAvailable: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db.sellPageAsset.findMany({
      where: {
        isSold: false,
      },
      include: {
        placer: {
          select: {
            id: true,
            name: true,
            profileUrl: true,
            customPageAssetCodeIssuer: true,
            pageAsset: {
              select: {
                code: true,
                issuer: true,
                thumbnail: true,
              },
            },
          },
        },
      },
      orderBy: {
        placedAt: "desc",
      },
    });
  }),

  buyWithWadzzo: protectedProcedure
    .input(
      z.object({
        assetId: z.number(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const asset = await ctx.db.sellPageAsset.findUnique({
        where: { id: input.assetId },
        include: { placer: true },
      });

      if (!asset || asset.isSold) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "Asset not found or already sold",
        });
      }

      if (asset.placerId === ctx.session.user.id) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Cannot buy your own asset" });
      }

      // Add your payment logic here
      // Check user balance, process payment, transfer asset, etc.

      // Update asset as sold
      await ctx.db.sellPageAsset.update({
        where: { id: input.assetId },
        data: {
          isSold: true,
          soldAt: new Date(),
        },
      });

      return { success: true };
    }),

  buyWithXLM: protectedProcedure
    .input(
      z.object({
        assetId: z.number(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const asset = await ctx.db.sellPageAsset.findUnique({
        where: { id: input.assetId },
        include: { placer: true },
      });

      if (!asset || asset.isSold) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "Asset not found or already sold",
        });
      }

      if (asset.priceXLM <= 0) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "XLM payment not available for this asset",
        });
      }

      if (asset.placerId === ctx.session.user.id) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Cannot buy your own asset" });
      }

      // Add your XLM payment logic here
      // Process Stellar transaction, verify payment, transfer asset, etc.

      // Update asset as sold
      await ctx.db.sellPageAsset.update({
        where: { id: input.assetId },
        data: {
          isSold: true,
          soldAt: new Date(),
        },
      });

      return { success: true };
    }),
  getXDR: protectedProcedure
    .input(
      z.object({
        assetId: z.number(),
        paymentOption: z.enum(["wadzzo", "xlm"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const asset = await ctx.db.sellPageAsset.findUnique({
        where: { id: input.assetId },
        include: {
          placer: {
            select: {
              customPageAssetCodeIssuer: true,
              pageAsset: true,
              storageSecret: true,
            },
          },
        },
      });

      if (!asset || asset.isSold) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "Asset not found or already sold",
        });
      }

      if (!asset.placer) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "Placer does not have a  page asset code issuer",
        });
      }
      let code = "";
      let issuer = "";
      if (asset.placer.customPageAssetCodeIssuer) {
        const [assetCode, assetIssuer] = asset.placer.customPageAssetCodeIssuer.split("-");
        if (assetCode && assetIssuer) {
          code = assetCode;
          issuer = assetIssuer;
        }
      }
      if (asset.placer.pageAsset) {
        if (asset.placer.pageAsset.code && asset.placer.pageAsset.issuer) {
          code = asset.placer.pageAsset.code;
          issuer = asset.placer.pageAsset.issuer;
        }
      }

      if (!code || !issuer) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "Invalid custom page asset code issuer format",
        });
      }

      // Generate XDR for the asset transfer
      if (input.paymentOption === "wadzzo") {
        return await GetPageAssetBuyXDRInPlatform({
          code,
          issuer,
          amountToSell: asset.amountToSell,
          price: asset.price,
          storageSecret: asset.placer.storageSecret,
          userId: ctx.session.user.id,
        });
      } else if (input.paymentOption === "xlm") {
        return await GetPageAssetBuyXDRInXLM({
          code,
          issuer,
          amountToSell: asset.amountToSell,
          priceXLM: asset.priceXLM,
          storageSecret: asset.placer.storageSecret,
          userId: ctx.session.user.id,
        });
      } else {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Invalid payment option" });
      }
    }),
});
