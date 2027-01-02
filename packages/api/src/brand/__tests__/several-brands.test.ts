import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// An admin working for several brands at once (Admin's brand picker): who may, and one copy each.
vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));
vi.mock("@wadzzo/storage", () => ({ createOptimizedImage: vi.fn(async () => "optimized") }));

vi.mock("../assistant/run", () => ({ engineSession: vi.fn(), mayUseEngine: vi.fn() }));
vi.mock("../server/stellar/item-for-brand", () => ({ createItemForBrand: vi.fn() }));

const WADZZO = { id: "wadzzo", name: "Wadzzo", isRoot: true };
const CLINTON = { id: "clintoncounty", name: "Clinton County", isRoot: false };
type Site = typeof WADZZO;

const BRANDS: Record<string, string> = {
  CLINTON_A: "clintoncounty",
  CLINTON_B: "clintoncounty",
  WADZZO_A: "wadzzo",
};

function ctxFor(site: Site, callerId: string, adminOf: Site | null) {
  const db = {
    creator: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        BRANDS[where.id]
          ? { id: where.id, platformId: BRANDS[where.id], aprovalSend: true, approved: true }
          : null,
      ),
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in
          .filter((id) => BRANDS[id])
          .map((id) => ({ id, name: id, platformId: BRANDS[id] })),
      ),
    },
    admin: {
      findUnique: vi.fn(async () =>
        adminOf ? { platformId: adminOf.id, platform: { isRoot: adminOf.isRoot } } : null,
      ),
    },
    location: {
      // The map asks for pins through their group.
      findMany: vi.fn(async (_q: { where: Record<string, unknown> }) => []),
    },
    locationGroup: {
      findMany: vi.fn(async (_q: { where: Record<string, unknown> }) => []),
      create: vi.fn(async (_q: { data: Record<string, unknown> }) => ({ id: "g1" })),
    },
    hotspot: {
      findMany: vi.fn(async (_q: { where: Record<string, unknown> }) => []),
      create: vi.fn(async (_q: { data: Record<string, unknown> }) => ({ id: "h1" })),
    },
    hunt: { findMany: vi.fn(async (_q: { where: Record<string, unknown> }) => []) },
    mapEmbed: {
      findMany: vi.fn(async (_q: { where: Record<string, unknown> }) => []),
      findUnique: vi.fn(async () => ({ id: "e1", creatorId: "WADZZO_A" })),
      create: vi.fn(async (_q: { data: Record<string, unknown> }) => ({ id: "e2" })),
      delete: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => run(db)),
  };
  return {
    db,
    platform: site,
    headers: new Headers(),
    session: { user: { id: callerId }, expires: "2099-01-01" },
  };
}

type Procs = Record<string, (input?: unknown) => Promise<unknown>>;
let pins: (ctx: unknown) => Procs;
let hunts: (ctx: unknown) => Procs;
let embeds: (ctx: unknown) => Procs;
beforeAll(async () => {
  const [{ createCallerFactory }, pin, hunt, embed] = await Promise.all([
    import("../trpc"),
    import("../routers/maps/pin"),
    import("../routers/maps/hunt"),
    import("../routers/embeds"),
  ]);
  pins = createCallerFactory(pin.pinRouter) as never;
  hunts = createCallerFactory(hunt.huntRouter) as never;
  embeds = createCallerFactory(embed.embedsRouter) as never;
});
beforeEach(() => vi.clearAllMocks());

const clintonAdmin = () => ctxFor(CLINTON, "ADMIN", CLINTON);
const wadzzoAdmin = () => ctxFor(WADZZO, "ADMIN", WADZZO);
const notFound = { code: "NOT_FOUND" };

const day = 86_400_000;
const pin = {
  lat: 40,
  lng: -77,
  radius: 50,
  title: "Summer fair",
  description: "",
  startDate: new Date(),
  endDate: new Date(Date.now() + day),
  url: "https://example.com",
  autoCollect: false,
  pinNumber: 2,
  pinCollectionLimit: 10,
  multiPin: false,
  tier: "public",
};

describe("seeing several brands together", () => {
  const lists: [string, (ctx: unknown, ids: string[]) => Promise<unknown>, string][] = [
    ["pins", (c, ids) => pins(c).getCreatorPins!({ creator_id: ids }), "location"],
    ["hotspots", (c, ids) => pins(c).getCreatorHotspots!({ creatorId: ids }), "hotspot"],
    ["hunts", (c, ids) => hunts(c).list!({ creatorIds: ids }), "hunt"],
    ["embeds", (c, ids) => embeds(c).list!({ creatorIds: ids }), "mapEmbed"],
    [
      "pin management",
      (c, ids) => pins(c).getLocationGroups!({ type: "general", creatorIds: ids }),
      "locationGroup",
    ],
    ["hotspot management", (c, ids) => pins(c).getHotspots!({ creatorIds: ids }), "hotspot"],
  ];

  it.each(lists)("lists every picked brand's %s", async (_name, list, table) => {
    const ctx = clintonAdmin();
    await list(ctx, ["CLINTON_A", "CLINTON_B"]);
    const { where } = ctx.db[table as "hunt"].findMany.mock.calls[0]![0];
    const owner = (where.locationGroup as typeof where | undefined) ?? where;
    expect(owner.creatorId).toEqual({ in: ["CLINTON_A", "CLINTON_B"] });
  });

  it.each(lists)("refuses all %s when one brand is another platform's", async (_n, list, table) => {
    const ctx = clintonAdmin();
    await expect(list(ctx, ["CLINTON_A", "WADZZO_A"])).rejects.toMatchObject(notFound);
    expect(ctx.db[table as "hunt"].findMany).not.toHaveBeenCalled();
  });

  it.each(lists)("is for admins only: %s", async (_n, list) => {
    await expect(
      list(ctxFor(CLINTON, "CLINTON_A", null), ["CLINTON_A", "CLINTON_B"]),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("one pin for several brands", () => {
  it("makes one copy per brand, on the brand's own platform", async () => {
    const ctx = wadzzoAdmin();
    await expect(
      pins(ctx).createForBrands!({ ...pin, creatorIds: ["CLINTON_A", "WADZZO_A", "CLINTON_A"] }),
    ).resolves.toEqual({ created: 2 });
    expect(ctx.db.$transaction).toHaveBeenCalledTimes(1);
    expect(ctx.db.locationGroup.create.mock.calls.map(([q]) => q.data)).toMatchObject([
      { creatorId: "CLINTON_A", platformId: "clintoncounty", approved: true, layerId: null },
      { creatorId: "WADZZO_A", platformId: "wadzzo", approved: true, layerId: null },
    ]);
  });

  it("makes nothing when one brand is out of scope", async () => {
    const ctx = clintonAdmin();
    await expect(
      pins(ctx).createForBrands!({ ...pin, creatorIds: ["CLINTON_A", "WADZZO_A"] }),
    ).rejects.toMatchObject(notFound);
    expect(ctx.db.locationGroup.create).not.toHaveBeenCalled();
  });

  it("refuses what belongs to one brand: a paid tier, its own shape", async () => {
    const ctx = wadzzoAdmin();
    const creatorIds = ["CLINTON_A", "WADZZO_A"];
    await expect(
      pins(ctx).createForBrands!({ ...pin, creatorIds, tier: "12" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      pins(ctx).createForBrands!({ ...pin, creatorIds, look: { shape: "shape_of_one" } }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(ctx.db.locationGroup.create).not.toHaveBeenCalled();
  });

  it("refuses more brands than one change allows", async () => {
    const ctx = wadzzoAdmin();
    const creatorIds = Array.from({ length: 51 }, (_, i) => `b${i}`);
    await expect(pins(ctx).createForBrands!({ ...pin, creatorIds })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});

describe("an admin's embeds", () => {
  it("is made for the brand, on its platform", async () => {
    const ctx = wadzzoAdmin();
    await embeds(ctx).create!({
      creatorId: "CLINTON_A",
      name: "Fair map",
      centerLat: 40,
      centerLng: -77,
      zoom: 10,
      userLocation: false,
      gestureMode: "COOPERATIVE",
      theme: "LIGHT",
      accentColor: "#22c55e",
      pinSource: "CREATOR",
      pinTypes: [],
      showFilterChips: true,
      showSearch: true,
      showNearby: true,
      showMurals: false,
      eventsLabel: "Events",
      eventsUrl: null,
      bountiesLabel: "Bounties",
      bountiesUrl: null,
      allowedDomains: [],
    });
    expect(ctx.db.mapEmbed.create.mock.calls[0]![0].data).toMatchObject({
      creatorId: "CLINTON_A",
      platformId: "clintoncounty",
    });
  });

  it("hides another platform's, and another brand's from a brand", async () => {
    await expect(embeds(clintonAdmin()).get!({ id: "e1" })).rejects.toMatchObject(notFound);
    await expect(
      embeds(ctxFor(CLINTON, "CLINTON_A", null)).get!({ id: "e1" }),
    ).rejects.toMatchObject(notFound);
    await expect(embeds(wadzzoAdmin()).get!({ id: "e1" })).resolves.toMatchObject({ id: "e1" });
  });
});
