/**
 * The brand's own portal functions the assistant may use (docs/assistant). An allow-list: a
 * function not listed here can't be found or run. Rules for adding one:
 * - it acts only on the signed-in brand, or, when it takes record ids (`takesIds`), its own checks
 *   refuse another brand's records: add its row to `CROSS_BRAND` in
 *   `__tests__/cross-brand.db.test.ts`;
 * - nothing admin, sign-in, tokens or AI keys; a wallet-signed one is marked `wallet` and runs
 *   only in the brand's browser; never the payout or storage wallet,
 *   deleting the brand, membership payments or notifications to every fan.
 */
import type { AssistantPage } from "@wadzzo/agent-contract";
import type { db as Db } from "@wadzzo/db/server";

import type { BareValue } from "./fields";

export type CatalogueEntry = {
  /** The tRPC path, e.g. "fan.asset.myAssets". */
  id: string;
  kind: "read" | "change";
  /** What it does, in the brand's words: "List your store items". */
  title: string;
  area: AssistantPage;
  /** More words people use for it, for `findActions`. */
  words: string[];
  /** Deletes, spends or ends something: a red confirm button. */
  danger?: boolean;
  /** Takes record or brand ids: covered by the cross-brand test. */
  takesIds?: boolean;
  /** The portal page that does the same, for "open it there". */
  page?: string;
  /**
   * The brand's wallet signs it: the card runs it in the browser with the form's own routine
   * (`WALLET_RUNNERS` in apps/brand) and reports back; the server never runs it.
   */
  wallet?: boolean;
  /**
   * What's there now, for a function that writes every key it takes: the card starts from it,
   * so a change to one key never empties the others (a rename keeps the bio).
   */
  startFrom?: (db: typeof Db, creatorId: string) => Promise<Record<string, unknown>>;
  /** Input keys the function ignores: the card leaves them out. */
  skip?: string[];
  /** Takes one bare value, not named fields: how the card names it. */
  value?: BareValue;
};

const read = (
  id: string,
  area: AssistantPage,
  title: string,
  words: string[],
  more: Partial<CatalogueEntry> = {},
): CatalogueEntry => ({ id, kind: "read", area, title, words, ...more });

const change = (
  id: string,
  area: AssistantPage,
  title: string,
  words: string[],
  more: Partial<CatalogueEntry> = {},
): CatalogueEntry => ({ id, kind: "change", area, title, words, ...more });

export const CATALOGUE: readonly CatalogueEntry[] = [
  // ── Store ────────────────────────────────────────────────────────────────
  read(
    "fan.asset.myAssets",
    "store",
    "List your store items",
    ["items", "store", "shop", "products", "assets", "collectibles"],
    { page: "/stores" },
  ),
  read(
    "fan.item.get",
    "store",
    "One store item's details (price, copies, sold)",
    ["item", "price", "copies", "supply", "details"],
    { takesIds: true, page: "/stores" },
  ),
  read(
    "fan.creator.getCreatorShopAssetBalance",
    "store",
    "How many of each store item you still hold",
    ["balance", "holding", "stock", "left", "items"],
    { page: "/stores" },
  ),
  read(
    "fan.gift.items",
    "store",
    "Items you can gift to fans",
    ["gift", "gifts", "send", "items"],
    { page: "/gifts" },
  ),
  change(
    "fan.item.create",
    "store",
    "Make a new store item (your wallet signs it)",
    ["new", "create", "add", "item", "product", "sell", "store", "shop"],
    { wallet: true, page: "/stores" },
  ),
  change(
    "fan.item.update",
    "store",
    "Change a store item's name, description, price or copies",
    ["edit", "price", "rename", "item", "description"],
    { takesIds: true, page: "/stores" },
  ),
  change(
    "fan.creator.updatePageAssetPrice",
    "store",
    "Change the price of your page token",
    ["price", "page token", "page asset", "membership token"],
    { page: "/settings" },
  ),

  // ── Posts and the brand page ───────────────────────────────────────────────
  read(
    "fan.creator.profileOverview",
    "posts",
    "Your brand page: followers, posts and bounties counts",
    ["followers", "posts", "page", "profile", "bounties", "fans", "count"],
    { page: "/posts" },
  ),
  read(
    "fan.post.myPosts",
    "posts",
    "List your posts",
    ["posts", "post", "updates", "written", "feed"],
    { page: "/posts" },
  ),
  read(
    "bounty.Bounty.getAllBountyByUserId",
    "posts",
    "List your bounties",
    ["bounties", "bounty", "tasks", "challenges"],
    { page: "/bounties" },
  ),
  change(
    "fan.creator.updateCreatorProfile",
    "posts",
    "Change your brand's name or bio",
    ["name", "bio", "about", "profile", "rename"],
    // Saves only the name and bio (the pictures have their own changes).
    {
      page: "/settings",
      skip: ["profileUrl"],
      startFrom: async (db, creatorId) => {
        const c = await db.creator.findUnique({
          where: { id: creatorId },
          select: { name: true, bio: true },
        });
        return { name: c?.name ?? "", description: c?.bio ?? null };
      },
    },
  ),
  change(
    "fan.creator.changeCreatorProfilePicture",
    "posts",
    "Change your brand's profile picture",
    ["profile picture", "logo", "avatar", "photo"],
    { value: { label: "Profile picture", picture: true }, page: "/settings" },
  ),
  change(
    "fan.creator.changeCreatorCoverPicture",
    "posts",
    "Change your brand page's cover picture",
    ["cover", "banner", "header", "picture"],
    { value: { label: "Cover picture", picture: true }, page: "/settings" },
  ),
  change(
    "fan.member.createMembership",
    "posts",
    "Make a new membership tier",
    ["membership", "tier", "new", "subscription", "plan"],
    { page: "/membership" },
  ),
  change(
    "fan.member.editTierModal",
    "posts",
    "Change a membership tier",
    ["membership", "tier", "edit", "price", "perks"],
    { takesIds: true, page: "/membership" },
  ),
  change(
    "fan.member.deleteTier",
    "posts",
    "Delete a membership tier",
    ["membership", "tier", "delete", "remove"],
    { takesIds: true, danger: true, page: "/membership" },
  ),
  change(
    "fan.post.create",
    "posts",
    "Write a post (your followers are told)",
    ["post", "write", "new", "update", "share"],
    { page: "/posts" },
  ),
  change("fan.post.deletePost", "posts", "Delete a post", ["delete", "remove", "post"], {
    takesIds: true,
    danger: true,
    value: { label: "Post", hidden: true },
    page: "/posts",
  }),
  change(
    "fan.post.deleteComment",
    "posts",
    "Delete your own comment on a post",
    ["delete", "remove", "comment"],
    { takesIds: true, danger: true, value: { label: "Comment", hidden: true }, page: "/posts" },
  ),
  change(
    "bounty.Bounty.updateBounty",
    "posts",
    "Change a bounty's title, description or entry rule",
    ["bounty", "edit", "change", "title"],
    { takesIds: true, page: "/bounties" },
  ),
  change(
    "bounty.Bounty.updateBountySubmissionStatus",
    "posts",
    "Approve or reject a bounty entry",
    ["bounty", "entry", "submission", "approve", "reject", "review"],
    { takesIds: true, page: "/bounties" },
  ),
  change(
    "fan.notification.markAllRead",
    "posts",
    "Mark all your notifications read",
    ["notifications", "read", "mark", "clear"],
    { page: "/notifications" },
  ),
  change(
    "fan.notification.clearRead",
    "posts",
    "Clear your read notifications",
    ["notifications", "clear", "delete", "read"],
    { danger: true, page: "/notifications" },
  ),

  // ── Events and announcements ───────────────────────────────────────────────
  read(
    "events.myEvents",
    "events",
    "List your events",
    ["events", "event", "upcoming", "past", "rsvp"],
    { page: "/events" },
  ),
  read(
    "events.myAnnouncements",
    "events",
    "List your announcements",
    ["announcements", "news", "notices", "pinned"],
    { page: "/events" },
  ),
  change(
    "events.setPinned",
    "events",
    "Pin or unpin an announcement",
    ["pin", "unpin", "announcement", "top"],
    { takesIds: true, page: "/events" },
  ),
  change(
    "events.deleteComment",
    "events",
    "Delete a comment on your event or announcement",
    ["delete", "remove", "comment", "event", "announcement"],
    { takesIds: true, danger: true, page: "/events" },
  ),

  // ── Map: pins, hotspots, hunts, layers, shapes, templates ─────────────────
  read("maps.pin.getMyPins", "map", "List your pins", ["pins", "drops", "map", "locations"], {
    page: "/pins/manage",
  }),
  read("maps.pin.myHotspots", "map", "List your hotspots", ["hotspots", "areas", "drops"], {
    page: "/pins",
  }),
  read(
    "maps.pin.getSummary",
    "map",
    "How many pins you have of each kind",
    ["pins", "count", "summary", "kinds", "types"],
    { page: "/pins/manage" },
  ),
  read(
    "maps.hunt.list",
    "map",
    "List your treasure hunts",
    ["hunts", "hunt", "treasure", "puzzle", "trails"],
    { takesIds: true, page: "/pins?hunts=1" },
  ),
  change(
    "maps.hunt.submit",
    "map",
    "Publish a hunt (it goes live, no review)",
    ["send", "submit", "review", "hunt", "publish"],
    { takesIds: true, page: "/pins?hunts=1" },
  ),
  change(
    "maps.hunt.end",
    "map",
    "End a hunt now (its spots leave the map; fans keep their pieces)",
    ["end", "stop", "finish", "hunt"],
    { takesIds: true, danger: true, page: "/pins?hunts=1" },
  ),
  change(
    "maps.hunt.duplicate",
    "map",
    "Copy a hunt as a new draft",
    ["copy", "duplicate", "again", "hunt"],
    { takesIds: true, page: "/pins?hunts=1" },
  ),
  change(
    "maps.hunt.delete",
    "map",
    "Delete a hunt nobody has started",
    ["delete", "remove", "hunt"],
    { takesIds: true, danger: true, page: "/pins?hunts=1" },
  ),
  change(
    "maps.layer.create",
    "map",
    "Make a new map layer",
    ["new", "add", "create", "layer", "group", "category"],
    { takesIds: true, page: "/pins" },
  ),
  change(
    "maps.layer.delete",
    "map",
    "Delete a map layer (its pins stay, without a layer)",
    ["delete", "remove", "layer"],
    { takesIds: true, danger: true, page: "/pins" },
  ),
  change(
    "maps.template.create",
    "map",
    "Save a pin template",
    ["new", "save", "template", "preset"],
    { takesIds: true, page: "/pins/templates" },
  ),
  change(
    "maps.template.update",
    "map",
    "Rename or change a pin template",
    ["rename", "change", "edit", "template"],
    { takesIds: true, page: "/pins/templates" },
  ),
  change(
    "maps.template.duplicate",
    "map",
    "Copy a pin template",
    ["copy", "duplicate", "template"],
    { takesIds: true, page: "/pins/templates" },
  ),
  change("maps.template.delete", "map", "Delete a pin template", ["delete", "remove", "template"], {
    takesIds: true,
    danger: true,
    page: "/pins/templates",
  }),
  change("maps.shape.update", "map", "Rename a pin shape", ["rename", "shape", "pin shape"], {
    takesIds: true,
    page: "/pins/studio",
  }),
  change(
    "maps.shape.archive",
    "map",
    "Hide a pin shape from the picker, or bring it back",
    ["archive", "hide", "unhide", "shape"],
    { takesIds: true, danger: true, page: "/pins/studio" },
  ),
  change(
    "maps.shape.delete",
    "map",
    "Delete a pin shape nothing uses",
    ["delete", "remove", "shape"],
    { takesIds: true, danger: true, page: "/pins/studio" },
  ),
  change(
    "maps.custom.rename",
    "map",
    "Rename a map design or change its description",
    ["rename", "map design", "style", "description"],
    { takesIds: true, page: "/pins/editor" },
  ),
  change(
    "maps.custom.publish",
    "map",
    "Publish a map design so fans see it",
    ["publish", "live", "map design", "style"],
    { takesIds: true, page: "/pins/editor" },
  ),
  change(
    "maps.custom.unpublish",
    "map",
    "Take a map design off the map",
    ["unpublish", "hide", "map design", "style"],
    { takesIds: true, danger: true, page: "/pins/editor" },
  ),
  change(
    "maps.custom.revert",
    "map",
    "Put a map design back to an older version",
    ["revert", "undo", "older", "version", "map design"],
    { takesIds: true, danger: true, page: "/pins/editor" },
  ),
  change(
    "maps.custom.delete",
    "map",
    "Delete a map design",
    ["delete", "remove", "map design", "style"],
    { takesIds: true, danger: true, page: "/pins/editor" },
  ),
  change(
    "maps.pin.updateLocationGroup",
    "map",
    "Change a pin's details (name, dates, picture, link, how many)",
    ["edit", "change", "update", "pin", "drop", "title", "date", "picture"],
    { takesIds: true, page: "/pins/manage" },
  ),
  change(
    "maps.pin.deleteLocationGroup",
    "map",
    "Delete a pin",
    ["delete", "remove", "pin", "drop"],
    { takesIds: true, danger: true, page: "/pins/manage" },
  ),
  change(
    "maps.pin.bulkDeleteLocationGroups",
    "map",
    "Delete several pins",
    ["delete", "remove", "pins", "many", "all"],
    { takesIds: true, danger: true, page: "/pins/manage" },
  ),
  change(
    "maps.pin.toggleAutoCollect",
    "map",
    "Turn auto-collect on or off for a pin",
    ["auto collect", "autocollect", "collect", "pin"],
    { takesIds: true, page: "/pins/manage" },
  ),
  change(
    "maps.pin.toggleHotspotActive",
    "map",
    "Pause or resume a hotspot",
    ["pause", "resume", "stop", "start", "hotspot"],
    { takesIds: true, page: "/pins/manage" },
  ),
  change(
    "maps.pin.deleteHotspotDropGroup",
    "map",
    "Delete one drop of a hotspot",
    ["delete", "remove", "drop", "hotspot"],
    { takesIds: true, danger: true, page: "/pins/manage" },
  ),
  read(
    "maps.layer.list",
    "map",
    "List your map layers",
    ["layers", "layer", "groups", "categories"],
    { takesIds: true, page: "/pins" },
  ),
  change(
    "maps.layer.update",
    "map",
    "Rename a map layer or change its icon or colour",
    ["rename", "layer", "icon", "colour", "color"],
    { takesIds: true, page: "/pins" },
  ),
  read(
    "maps.shape.list",
    "map",
    "List your pin shapes",
    ["shapes", "pin shapes", "look", "icons"],
    { takesIds: true, page: "/pins/studio" },
  ),
  read("maps.template.list", "map", "List your pin templates", ["templates", "presets", "saved"], {
    takesIds: true,
    page: "/pins/templates",
  }),

  // ── Redeem ─────────────────────────────────────────────────────────────────
  read(
    "maps.pin.getRedeemSummary",
    "redeem",
    "Rewards, redeemed and collected counts",
    ["redeem", "redeemed", "rewards", "codes", "claimed"],
    { page: "/redeem" },
  ),
  read(
    "maps.pin.getRedeemedByCreator",
    "redeem",
    "Pins fans redeemed",
    ["redeem", "redeemed", "claims", "rewards"],
    { page: "/redeem" },
  ),
  read("qr.getQRItemStats", "redeem", "QR code scans", ["qr", "scans", "codes"], {
    page: "/redeem",
  }),

  change(
    "qr.createQRItem",
    "redeem",
    "Make a QR code item (a 3D model fans scan)",
    ["new", "create", "qr", "code", "model"],
    { page: "/redeem" },
  ),
  change("qr.updateQRItem", "redeem", "Change a QR code item", ["edit", "change", "qr", "code"], {
    takesIds: true,
    page: "/redeem",
  }),
  change(
    "qr.toggleQRItemStatus",
    "redeem",
    "Turn a QR code item on or off",
    ["on", "off", "pause", "qr", "code"],
    { takesIds: true, page: "/redeem" },
  ),
  change("qr.deleteQRItem", "redeem", "Delete a QR code item", ["delete", "remove", "qr", "code"], {
    takesIds: true,
    danger: true,
    page: "/redeem",
  }),

  // ── Reports ────────────────────────────────────────────────────────────────
  read(
    "maps.report.summary",
    "reports",
    "Collection report for a date range",
    ["report", "collections", "collected", "stats", "analytics", "visits"],
    { takesIds: true, page: "/reports" },
  ),
  read("embeds.list", "reports", "Your website map embeds", ["embeds", "website", "widget"], {
    page: "/embeds",
  }),

  change(
    "embeds.create",
    "reports",
    "Make a website map embed",
    ["new", "create", "embed", "website", "widget"],
    { page: "/embeds" },
  ),
  change(
    "embeds.update",
    "reports",
    "Change a website map embed",
    ["edit", "change", "embed", "website", "widget"],
    { takesIds: true, page: "/embeds" },
  ),
  change(
    "embeds.setEnabled",
    "reports",
    "Turn a website map embed on or off",
    ["on", "off", "enable", "disable", "embed"],
    { takesIds: true, page: "/embeds" },
  ),
  change(
    "embeds.duplicate",
    "reports",
    "Copy a website map embed",
    ["copy", "duplicate", "embed"],
    { takesIds: true, page: "/embeds" },
  ),
  change("embeds.delete", "reports", "Delete a website map embed", ["delete", "remove", "embed"], {
    takesIds: true,
    danger: true,
    page: "/embeds",
  }),

  // ── AI and credits ─────────────────────────────────────────────────────────
  read(
    "ai.usage",
    "ai",
    "AI credits used and left today",
    ["ai", "credits", "usage", "left", "limit", "quota"],
    { page: "/ai" },
  ),
  read(
    "aiSettings.overview",
    "ai",
    "Your AI keys and plan (no key values)",
    ["ai", "keys", "provider", "plan", "credits"],
    { page: "/ai" },
  ),

  // ── Wallet (reading only) ─────────────────────────────────────────────────
  read(
    "walletBalance.wallBalance.getWalletsBalance",
    "settings",
    "Your wallet balances",
    ["wallet", "balance", "money", "xlm", "funds"],
    { page: "/wallet" },
  ),

  // ── Settings ───────────────────────────────────────────────────────────────
  read("homeArea.brand", "settings", "Your home area", ["home area", "area", "region", "where"], {
    takesIds: true,
    page: "/settings?tab=home-area",
  }),
  change(
    "homeArea.saveBrand",
    "settings",
    "Set or clear your home area",
    ["home area", "area", "region", "set", "clear"],
    { takesIds: true, page: "/settings?tab=home-area" },
  ),
];

const BY_ID = new Map(CATALOGUE.map((e) => [e.id, e]));

export const entry = (id: string): CatalogueEntry | undefined => BY_ID.get(id);
