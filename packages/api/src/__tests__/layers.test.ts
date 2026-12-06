import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

import { checkLayer, layerFilterWhere, layerMapWhere, mapLayerChips } from "../shared/layers";
import { matchRoute } from "../ar/mobile/routes";

describe("layerFilterWhere", () => {
  it("doesn't filter when no layer is asked for (the App Store app)", () => {
    expect(layerFilterWhere(undefined)).toEqual({});
  });

  it('"none" means regular pins only', () => {
    expect(layerFilterWhere("none")).toEqual({ layerId: null });
  });

  it("a chip id, or several joined by commas, means those layers' pins", () => {
    expect(layerFilterWhere("a")).toEqual({ layerId: { in: ["a"] } });
    expect(layerFilterWhere("a, b,")).toEqual({ layerId: { in: ["a", "b"] } });
  });
});

describe("layerMapWhere", () => {
  it("filters nothing when no map is sent (older app builds)", () => {
    expect(layerMapWhere(undefined)).toEqual({});
  });

  it("on Default: regular drops, layers on all maps, and layers marked for Default", () => {
    expect(layerMapWhere("default")).toEqual({
      OR: [
        { layerId: null },
        { layer: { maps: { none: {} }, onDefault: false } },
        { layer: { onDefault: true } },
      ],
    });
  });

  it("on a custom map: regular drops, layers on all maps, and layers linked to that map", () => {
    expect(layerMapWhere("M1")).toEqual({
      OR: [
        { layerId: null },
        { layer: { maps: { none: {} }, onDefault: false } },
        { layer: { maps: { some: { mapId: "M1" } } } },
      ],
    });
  });
});

describe("mapLayerChips", () => {
  it("gives each brand's layer its own chip, by name then brand", async () => {
    const db = {
      locationGroup: {
        groupBy: vi.fn(async () => [
          { layerId: "h1", _count: { _all: 2 } },
          { layerId: "h2", _count: { _all: 3 } },
          { layerId: "s1", _count: { _all: 1 } },
        ]),
      },
      pinLayer: {
        findMany: vi.fn(async () => [
          {
            id: "s1",
            name: "School",
            icon: "School",
            color: "#0090FF",
            creator: { name: "Acme", profileUrl: "acme.png" },
            onDefault: false,
            _count: { maps: 0 },
          },
          {
            id: "h2",
            name: "Hospital",
            icon: "Hospital",
            color: "#E5484D",
            creator: { name: "Zed", profileUrl: null },
            onDefault: false,
            _count: { maps: 2 },
          },
          {
            id: "h1",
            name: "hospital",
            icon: "Hospital",
            color: "#46A758",
            creator: { name: "Acme", profileUrl: "acme.png" },
            onDefault: true,
            _count: { maps: 0 },
          },
        ]),
      },
    } as never;
    await expect(mapLayerChips(db, {})).resolves.toEqual([
      {
        id: "h1",
        name: "hospital",
        icon: "Hospital",
        color: "#46A758",
        brand: "Acme",
        brandImage: "acme.png",
        pinCount: 2,
        allMaps: false,
      },
      {
        id: "h2",
        name: "Hospital",
        icon: "Hospital",
        color: "#E5484D",
        brand: "Zed",
        brandImage: null,
        pinCount: 3,
        allMaps: false,
      },
      {
        id: "s1",
        name: "School",
        icon: "School",
        color: "#0090FF",
        brand: "Acme",
        brandImage: "acme.png",
        pinCount: 1,
        allMaps: true,
      },
    ]);
  });

  it("is empty when no live pin is in a layer", async () => {
    const db = {
      locationGroup: { groupBy: vi.fn(async () => []) },
      pinLayer: { findMany: vi.fn() },
    } as never;
    await expect(mapLayerChips(db, {})).resolves.toEqual([]);
  });
});

describe("checkLayer", () => {
  const db = (owner: string | null) =>
    ({
      pinLayer: { findUnique: vi.fn(async () => (owner ? { creatorId: owner } : null)) },
    }) as never;

  it("leaves the column alone when no layer is given, and allows No layer", async () => {
    await expect(checkLayer(db(null), "GBRAND", undefined)).resolves.toBeUndefined();
    await expect(checkLayer(db(null), "GBRAND", null)).resolves.toBeNull();
  });

  it("allows the brand's own layer", async () => {
    await expect(checkLayer(db("GBRAND"), "GBRAND", "L1")).resolves.toBe("L1");
  });

  it("refuses another brand's layer, or one that's gone", async () => {
    await expect(checkLayer(db("GOTHER"), "GBRAND", "L1")).rejects.toThrow(
      /isn't one of this brand's/,
    );
    await expect(checkLayer(db(null), "GBRAND", "L1")).rejects.toThrow(/isn't one of this brand's/);
  });

  it("keeps the layer a row already has without looking it up", async () => {
    const d = db(null);
    await expect(checkLayer(d, "GBRAND", "L1", "L1")).resolves.toBe("L1");
    expect(
      (d as { pinLayer: { findUnique: ReturnType<typeof vi.fn> } }).pinLayer.findUnique,
    ).not.toHaveBeenCalled();
  });
});

describe("maps.layer router", () => {
  const BRAND = "GBRAND";
  const WADZZO = { id: "wadzzo", name: "Wadzzo", isRoot: true };

  /** The links a nested `maps: { create }` would make. */
  const linked = (data: Record<string, unknown>) =>
    ((data.maps as { create?: { mapId: string }[] } | undefined)?.create ?? []).map((m) => ({
      mapId: m.mapId,
    }));

  /** A brand's session with a stand-in database. */
  function ctxFor(
    opts: {
      layerOwner?: string;
      maps?: {
        id: string;
        platformId: string;
        creatorId: string | null;
        name?: string;
        publishedBy?: string | null;
      }[];
      /** Maps the layer is already on. */
      links?: string[];
    } = {},
  ) {
    const db = {
      creator: {
        findUnique: vi.fn(async () => ({
          platformId: "wadzzo",
          aprovalSend: true,
          approved: true,
        })),
      },
      admin: { findUnique: vi.fn(async () => null) },
      pinLayer: {
        count: vi.fn(async () => 0),
        findMany: vi.fn(async () => [
          {
            id: "L1",
            name: "Hospitals",
            icon: "Hospital",
            color: "#E5484D",
            maps: [],
            onDefault: false,
            _count: { locationGroups: 3, hotspots: 1, trails: 2 },
          },
        ]),
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          creatorId: opts.layerOwner ?? BRAND,
          platformId: "wadzzo",
        })),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "L-new",
          ...data,
          maps: linked(data),
        })),
        update: vi.fn(
          async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
            id: where.id,
            ...data,
            maps: linked(data),
          }),
        ),
        delete: vi.fn(),
      },
      customMap: {
        findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
          (opts.maps ?? [])
            .filter((m) => where.id.in.includes(m.id))
            // Published unless the test says otherwise.
            .map((m) => ({ name: m.id, publishedBy: "x", ...m })),
        ),
      },
      pinLayerMap: {
        findMany: vi.fn(async () => (opts.links ?? []).map((mapId) => ({ mapId }))),
      },
    };
    return { ctx: { session: { user: { id: BRAND } }, platform: WADZZO, db }, db };
  }

  type Caller = {
    list: (input?: unknown) => Promise<unknown[]>;
    create: (input: unknown) => Promise<{ id: string }>;
    update: (input: unknown) => Promise<{ id: string }>;
    delete: (input: { id: string }) => Promise<{ id: string }>;
  };
  let caller: (ctx: unknown) => Caller;
  beforeAll(async () => {
    const { createCallerFactory } = await import("../brand/trpc");
    const { layerRouter } = await import("../brand/routers/maps/layer");
    const factory = createCallerFactory(layerRouter);
    caller = (ctx) => factory(ctx as never) as never;
  });

  const fields = { name: "Hospitals", icon: "Hospital", color: "#E5484D" };

  it("lists the brand's layers with what's in each", async () => {
    const { ctx, db } = ctxFor();
    await expect(caller(ctx).list()).resolves.toEqual([
      { id: "L1", ...fields, mapIds: [], pins: 3, hotspots: 1, trails: 2 },
    ]);
    expect(db.pinLayer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { creatorId: BRAND } }),
    );
  });

  it("makes a layer stamped with the brand and its platform", async () => {
    const { ctx, db } = ctxFor();
    await expect(caller(ctx).create(fields)).resolves.toMatchObject({ id: "L-new" });
    expect(db.pinLayer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { ...fields, creatorId: BRAND, platformId: "wadzzo" },
      }),
    );
    // Names are free: no uniqueness check, only the count.
    expect(db.pinLayer.count).toHaveBeenCalledWith({ where: { creatorId: BRAND } });
  });

  it("stops at the brand's layer limit", async () => {
    const { ctx, db } = ctxFor();
    db.pinLayer.count.mockResolvedValueOnce(30);
    await expect(caller(ctx).create(fields)).rejects.toThrow(/30 layers/);
    expect(db.pinLayer.create).not.toHaveBeenCalled();
  });

  it("refuses an icon that isn't on the list", async () => {
    const { ctx } = ctxFor();
    await expect(caller(ctx).create({ ...fields, icon: "Nope" })).rejects.toThrow();
  });

  it("renames the brand's own layer", async () => {
    const { ctx, db } = ctxFor();
    await caller(ctx).update({ ...fields, id: "L1", name: "Clinics" });
    expect(db.pinLayer.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "L1" }, data: { ...fields, name: "Clinics" } }),
    );
  });

  it("won't edit or delete another brand's layer", async () => {
    const { ctx, db } = ctxFor({ layerOwner: "GOTHER" });
    await expect(caller(ctx).update({ ...fields, id: "L1" })).rejects.toThrow(/owner or an admin/);
    await expect(caller(ctx).delete({ id: "L1" })).rejects.toThrow(/owner or an admin/);
    expect(db.pinLayer.update).not.toHaveBeenCalled();
    expect(db.pinLayer.delete).not.toHaveBeenCalled();
  });

  describe("show on maps (docs/map-editor D6, P2)", () => {
    const maps = [
      { id: "M-own", platformId: "wadzzo", creatorId: BRAND },
      { id: "M-platform", platformId: "wadzzo", creatorId: null },
      { id: "M-other", platformId: "wadzzo", creatorId: "GOTHER" },
      { id: "M-elsewhere", platformId: "other", creatorId: null },
    ];

    it("links a new layer to the brand's own and the platform's maps", async () => {
      const { ctx, db } = ctxFor({ maps });
      await expect(
        caller(ctx).create({ ...fields, mapIds: ["M-own", "M-platform"] }),
      ).resolves.toMatchObject({
        mapIds: ["M-own", "M-platform"],
      });
      expect(db.pinLayer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            maps: { create: [{ mapId: "M-own" }, { mapId: "M-platform" }] },
          }) as unknown,
        }),
      );
    });

    it("refuses another brand's map or another platform's", async () => {
      const { ctx, db } = ctxFor({ maps });
      await expect(caller(ctx).create({ ...fields, mapIds: ["M-other"] })).rejects.toThrow(
        /own maps/,
      );
      await expect(
        caller(ctx).update({ ...fields, id: "L1", mapIds: ["M-elsewhere"] }),
      ).rejects.toThrow(/own maps/);
      expect(db.pinLayer.create).not.toHaveBeenCalled();
      expect(db.pinLayer.update).not.toHaveBeenCalled();
    });

    it("won't put a layer on a map that isn't published, but keeps one it's already on", async () => {
      const withDraft = [
        ...maps,
        { id: "M-draft", platformId: "wadzzo", creatorId: BRAND, name: "Fair", publishedBy: null },
      ];
      const { ctx, db } = ctxFor({ maps: withDraft });
      await expect(caller(ctx).create({ ...fields, mapIds: ["M-draft"] })).rejects.toThrow(
        /Publish "Fair" first/,
      );
      await expect(
        caller(ctx).update({ ...fields, id: "L1", mapIds: ["M-own", "M-draft"] }),
      ).rejects.toThrow(/Publish "Fair" first/);
      expect(db.pinLayer.create).not.toHaveBeenCalled();
      expect(db.pinLayer.update).not.toHaveBeenCalled();

      const linked = ctxFor({ maps: withDraft, links: ["M-draft"] });
      await caller(linked.ctx).update({ ...fields, id: "L1", mapIds: ["M-own", "M-draft"] });
      expect(linked.db.pinLayer.update).toHaveBeenCalled();
    });

    it("puts a layer on Default only, or on Default and custom maps", async () => {
      const { ctx, db } = ctxFor({ maps });
      await expect(caller(ctx).create({ ...fields, mapIds: ["default"] })).resolves.toMatchObject({
        mapIds: ["default"],
      });
      expect(db.pinLayer.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: { ...fields, creatorId: BRAND, platformId: "wadzzo", onDefault: true },
        }),
      );
      await expect(
        caller(ctx).update({ ...fields, id: "L1", mapIds: ["default", "M-own"] }),
      ).resolves.toMatchObject({ mapIds: ["default", "M-own"] });
      expect(db.pinLayer.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: {
            ...fields,
            onDefault: true,
            maps: { deleteMany: {}, create: [{ mapId: "M-own" }] },
          },
        }),
      );
    });

    it("replaces the links on update; [] = all maps; left out = unchanged", async () => {
      const { ctx, db } = ctxFor({ maps });
      await caller(ctx).update({ ...fields, id: "L1", mapIds: [] });
      expect(db.pinLayer.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: { ...fields, onDefault: false, maps: { deleteMany: {}, create: [] } },
        }),
      );
      await caller(ctx).update({ ...fields, id: "L1" });
      expect(db.pinLayer.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: fields }),
      );
    });
  });

  it("deletes the brand's own layer", async () => {
    const { ctx, db } = ctxFor();
    await expect(caller(ctx).delete({ id: "L1" })).resolves.toEqual({ id: "L1" });
    expect(db.pinLayer.delete).toHaveBeenCalledWith({ where: { id: "L1" } });
  });
});

describe("mobile /pins contract", () => {
  const call = async (query: Record<string, string | undefined>) => {
    const list = vi.fn(async (_input: Record<string, unknown>) => []);
    const m = matchRoute("GET", "/pins");
    if (!m || typeof m === "string") throw new Error("no /pins route");
    await m.route.handler({
      req: new Request("http://x/api/mobile/v1/pins"),
      params: {},
      query,
      body: undefined,
      caller: { pins: { list } } as never,
      session: null,
    });
    return list.mock.calls[0]![0];
  };

  it("without ?layer= asks for every pin, as the App Store app always has", async () => {
    const input = await call({ lat: "41.8", lng: "-90.2", radiusKm: "50" });
    expect(input.layer).toBeUndefined();
    expect(input).toMatchObject({ lat: 41.8, lng: -90.2, radiusKm: 50 });
  });

  it("passes ?layer= through for newer app builds", async () => {
    expect((await call({ layer: "none" })).layer).toBe("none");
    expect((await call({ layer: "h1,h2" })).layer).toBe("h1,h2");
  });

  it("without ?map= sends no map, so nothing is filtered by map (older app builds)", async () => {
    const input = await call({ lat: "41.8", lng: "-90.2", radiusKm: "50" });
    expect(input.map).toBeUndefined();
  });

  it("passes ?map= through (docs/map-editor §6.2)", async () => {
    expect((await call({ map: "default" })).map).toBe("default");
    expect((await call({ map: "M1" })).map).toBe("M1");
  });

  it("has a /layers route", () => {
    const m = matchRoute("GET", "/layers");
    expect(m && typeof m !== "string" ? m.route.path : null).toBe("/layers");
  });

  it("passes ?brandId= through (a brand page's map)", async () => {
    expect((await call({ brandId: "B1", map: "default" })).brandId).toBe("B1");
    expect((await call({ lat: "41.8", lng: "-90.2", radiusKm: "50" })).brandId).toBeUndefined();
  });

  it("/maps?creatorId= lists one brand's maps", async () => {
    const list = vi.fn(async (_input?: unknown) => ({ maps: [], defaultId: null }));
    const m = matchRoute("GET", "/maps");
    if (!m || typeof m === "string") throw new Error("no /maps route");
    const run = (query: Record<string, string | undefined>) =>
      m.route.handler({
        req: new Request("http://x/api/mobile/v1/maps"),
        params: {},
        query,
        body: undefined,
        caller: { maps: { list } } as never,
        session: null,
      });
    await run({ creatorId: "C1" });
    expect(list).toHaveBeenLastCalledWith({ creatorId: "C1" });
    await run({});
    expect(list.mock.calls.at(-1)).toEqual([]);
  });

  it("has a /maps route that lists the fan's maps", async () => {
    const answer = { maps: [], defaultId: null };
    const list = vi.fn(async (_input?: unknown) => answer);
    const m = matchRoute("GET", "/maps");
    if (!m || typeof m === "string") throw new Error("no /maps route");
    const out = await m.route.handler({
      req: new Request("http://x/api/mobile/v1/maps"),
      params: {},
      query: {},
      body: undefined,
      caller: { maps: { list } } as never,
      session: null,
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(out).toBe(answer);
  });
});
