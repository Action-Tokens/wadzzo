import type { CreateNextContextOptions } from "@trpc/server/adapters/next";

import { ErrorCodes } from "@wadzzo/errors";
import { logAudit } from "@wadzzo/platform/server";
import { canAdminPlatform, isInPlatformScope } from "@wadzzo/platform/scope";

import { createTrpcContext, type TrpcContext } from "../context";
import { engineSession, mayUseEngine } from "./assistant/run";

/**
 * Admin pages that are a brand's own pages (Events, Templates, Pin shapes, Redeem, Posts,
 * Bounties, Stores, Membership; docs/admin-brand-pages). The page sends the brand in this header
 * and its calls run with the brand's own session, so every ownership check holds as it does for
 * the brand. Only what is listed here may be called that way, and every change is in the Audit log.
 *
 * Never list: sign-in, AI keys, payments, anything that moves the brand's money or tokens (making,
 * deleting or paying out a bounty, gifts, issuing or sending the page token), deleting the brand, admin functions.
 */
export const ACTING_HEADER = "x-acting-brand";

const READS = [
  "events.myEvents",
  "events.myEvent",
  "events.myAnnouncements",
  "events.attendees",
  "events.comments",
  "events.linkOptions",
  "maps.template.list",
  "maps.template.get",
  "maps.shape.list",
  "maps.shape.usage",
  "maps.layer.list",
  "maps.pin.getLocationGroupsWithConsumers",
  "maps.pin.getRedeemSummary",
  "maps.pin.getRedeemedByCreator",
  "fan.creator.meCreator",
  "fan.creator.getCreatorPageAsset",
  "fan.creator.profileOverview",
  "wallet.account.getCreatorPageAssetBalances",
  "fan.member.getAllMembership",
  "fan.asset.getCreatorPageAsset",
  "fan.asset.myAssets",
  "fan.asset.getMyMarketAsset",
  "fan.asset.getMyAssets",
  "fan.asset.getMySellPageAsset",
  "fan.gift.items",
  "fan.item.quote",
  "fan.post.getPosts",
  "fan.post.getAPost",
  "fan.post.getComments",
  "fan.post.isLiked",
  "marketplace.market.getACreatorNfts",
  "marketplace.market.getMarketAssetAvailableCopy",
  "bounty.Bounty.getAllBountyByUserId",
  "bounty.Bounty.getBountyByID",
  "bounty.Bounty.isOwnerOfBounty",
  "bounty.Bounty.getBountyAllSubmission",
  "bounty.Bounty.getBountyComments",
  "bounty.Bounty.listBountyDoubts",
  "bounty.Bounty.getBountyForUserCreator",
  "tag.myTags",
  "ai.usage",
  "aiSettings.callCost",
  "aiSettings.usage",
] as const;

/** Changes that only help fill in a form (the brand's AI allowance, uploads, a code looked up). */
const HELPERS = [
  "ai.fillForm",
  "ai.writeField",
  "ai.generateImage",
  "pinAgent.enhanceDescription",
  "tag.create",
  "tag.aiGenerate",
  "maps.shape.ai",
  "maps.shape.enhance",
  "maps.pin.lookupRedeemCode",
  "s3.getSignedURL",
  "s3.getSignedMultiURLs",
] as const;

const CHANGES = [
  "events.createEvent",
  "events.updateEvent",
  "events.deleteEvent",
  "events.createAnnouncement",
  "events.updateAnnouncement",
  "events.deleteAnnouncement",
  "events.setPinned",
  "events.deleteComment",
  "maps.template.create",
  "maps.template.update",
  "maps.template.duplicate",
  "maps.template.delete",
  "maps.shape.create",
  "maps.shape.update",
  "maps.shape.archive",
  "maps.shape.delete",
  "maps.pin.redeemByCode",
  "fan.post.create",
  "fan.post.deletePost",
  "fan.post.createComment",
  "fan.post.deleteComment",
  "fan.post.likeApost",
  "fan.post.unLike",
  "fan.member.createMembership",
  "fan.member.editTierModal",
  "fan.member.deleteTier",
  // The platform pays (docs/assistant): see the procedure.
  "fan.item.create",
  "fan.item.update",
  "fan.asset.updateAsset",
  // Listing the page token for sale; nothing moves until a fan buys.
  "fan.asset.sellPageAsset",
  "fan.asset.updateSellPageAsset",
  "fan.asset.deleteSoldPageAsset",
  "bounty.Bounty.updateBounty",
  "bounty.Bounty.updateBountySubmissionStatus",
  "bounty.Bounty.createBountyComment",
  "bounty.Bounty.deleteBountyComment",
  "bounty.Bounty.createUpdateBountyDoubtForCreatorAndUser",
] as const;

/** Everything an admin's page may call as the brand. */
export const ACTING_PATHS: ReadonlySet<string> = new Set([...READS, ...HELPERS, ...CHANGES]);
const LOGGED: ReadonlySet<string> = new Set(CHANGES);

/**
 * The context of a request made for `creatorId`: the brand's session and platform, for an admin
 * whose platform covers the brand (`mayUseEngine`: never a brand account that is itself an
 * admin). Otherwise signed out, and every call answers with the reason.
 */
export async function actingContext(ctx: TrpcContext, creatorId: string): Promise<TrpcContext> {
  const userId = ctx.session?.user?.id;
  const refuse = (message: string): TrpcContext => ({
    ...ctx,
    session: null,
    acting: { allows: () => false, refused: { code: ErrorCodes.AUTH_ADMIN_ONLY, message } },
  });
  if (!userId) return { ...ctx, session: null };
  // Only for another brand: a brand's own pages need no header.
  if (userId === creatorId) return refuse("Open your own brand in the Creator view.");

  const [admin, brand] = await Promise.all([
    ctx.db.admin.findUnique({
      where: { id: userId },
      select: { platformId: true, platform: { select: { isRoot: true } } },
    }),
    ctx.db.creator.findUnique({ where: { id: creatorId }, select: { platform: true } }),
  ]);
  if (!admin || !canAdminPlatform(admin, ctx.platform))
    return refuse("Only an admin can act for another brand.");
  if (!brand?.platform || !isInPlatformScope(ctx, brand.platform.id))
    return refuse("Brand not found.");
  if (!(await mayUseEngine(ctx.db, { userId, creatorId })))
    return refuse(
      "This brand's account is an admin itself, so only they can manage it, in their Creator view.",
    );
  const session = await engineSession(ctx.db, { userId, creatorId });
  if (!session) return refuse("Brand not found.");

  return {
    ...ctx,
    session,
    platform: brand.platform,
    acting: {
      actorId: userId,
      allows: (path) => ACTING_PATHS.has(path),
      onChange: async (path) => {
        if (!LOGGED.has(path)) return;
        await logAudit(
          { db: ctx.db, platform: ctx.platform },
          {
            action: `brandPage.${path}`,
            entityType: "Creator",
            entityId: creatorId,
            actorId: userId,
            targetPlatformId: brand.platform?.id,
          },
        );
      },
    },
  };
}

/** The portal's tRPC context: the signed-in person's, or the brand an admin's page acts for. */
export async function createBrandTrpcContext(opts: CreateNextContextOptions): Promise<TrpcContext> {
  const ctx = await createTrpcContext(opts);
  const asked = opts.req.headers[ACTING_HEADER];
  return typeof asked === "string" && asked ? actingContext(ctx, asked) : ctx;
}
