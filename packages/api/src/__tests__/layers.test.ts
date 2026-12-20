import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

import {
  checkLayer,
  inLayerShow,
  layerFilterWhere,
  mapLayerChips,
  parseLayerShow,
} from "../shared/layers";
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

describe("mapLayerChips", () => {
  it("gives each brand's layer its own chip, by name then brand, with its published design", async () => {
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
            design: null,
          },
          {
            id: "h2",
            name: "Hospital",
            icon: "Hospital",
            color: "#E5484D",
            creator: { name: "Zed", profileUrl: null },
            // a published design
            design: {
              id: "M2",
              publishedBy: "x",
              publishedVersion: 5,
              template: "wadzzo-3d",
              thumbnailUrl: null,
            },
          },
          {
            id: "h1",
            name: "hospital",
            icon: "Hospital",
            color: "#46A758",
            creator: { name: "Acme", profileUrl: "acme.png" },
            // a draft design: fans don't get it
            design: {
              id: "M1",
              publishedBy: null,
              publishedVersion: 0,
              template: "streets",
              thumbnailUrl: null,
            },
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
        allMaps: true,
        design: null,
      },
      {
        id: "h2",
        name: "Hospital",
        icon: "Hospital",
        color: "#E5484D",
        brand: "Zed",
        brandImage: null,
        pinCount: 3,
        allMaps: true,
        design: { id: "M2", version: 5, has3d: true },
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
        design: null,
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

  /** A brand's session with a stand-in database. */
  function ctxFor(
    opts: {
      layerOwner?: string;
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
        findMany: vi.fn(async (): Promise<unknown[]> => [
          {
            id: "L1",
            name: "Hospitals",
            icon: "Hospital",
            color: "#E5484D",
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
        })),
        update: vi.fn(
          async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
            id: where.id,
            ...data,
          }),
        ),
        delete: vi.fn(),
      },
      customMap: {
        findFirst: vi.fn(async (): Promise<unknown> => null),
        count: vi.fn(async () => 0),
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
  const row = (id: string) => ({
    id,
    ...fields,
    _count: { locationGroups: 0, hotspots: 0, trails: 0 },
  });

  it("lists the brand's layers with what's in each", async () => {
    const { ctx, db } = ctxFor();
    await expect(caller(ctx).list()).resolves.toEqual([
      { id: "L1", ...fields, design: null, pins: 3, hotspots: 1, trails: 2 },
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

  describe("layer designs (docs/layers)", () => {
    it("lists each layer's design: none, a draft, or a published one", async () => {
      const { ctx, db } = ctxFor();
      db.pinLayer.findMany.mockResolvedValueOnce([
        { ...row("L1"), design: null },
        {
          ...row("L2"),
          design: {
            id: "M2",
            publishedBy: null,
            publishedVersion: 0,
            template: "wadzzo-3d",
            thumbnailUrl: null,
          },
        },
        {
          ...row("L3"),
          design: {
            id: "M3",
            publishedBy: "x",
            publishedVersion: 4,
            template: "streets",
            thumbnailUrl: "t.png",
          },
        },
      ]);
      const list = (await caller(ctx).list()) as { id: string; design: unknown }[];
      expect(list.map((l) => [l.id, l.design])).toEqual([
        ["L1", null],
        ["L2", { id: "M2", published: false, version: 0, has3d: true, thumbnailUrl: null }],
        ["L3", { id: "M3", published: true, version: 4, has3d: false, thumbnailUrl: "t.png" }],
      ]);
    });

    it("ignores the map links an older brand portal still sends", async () => {
      const { ctx, db } = ctxFor();
      await caller(ctx).create({ ...fields, mapIds: ["M-own", "default"] });
      expect(db.pinLayer.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { ...fields, creatorId: BRAND, platformId: "wadzzo" } }),
      );
      await caller(ctx).update({ ...fields, id: "L1", mapIds: ["M-own"] });
      expect(db.pinLayer.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "L1" }, data: fields }),
      );
    });

    it("gives the brand's base look, or null", async () => {
      const { ctx, db } = ctxFor();
      const b = caller(ctx) as Caller & { base: (i?: unknown) => Promise<unknown> };
      await expect(b.base()).resolves.toBeNull();
      db.customMap.findFirst.mockResolvedValueOnce({
        id: "MB",
        publishedBy: "x",
        publishedVersion: 2,
        template: "wadzzo-3d",
        thumbnailUrl: null,
      });
      await expect(b.base()).resolves.toEqual({
        id: "MB",
        published: true,
        version: 2,
        has3d: true,
        thumbnailUrl: null,
      });
      expect(db.customMap.findFirst).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { platformId: "wadzzo", creatorId: BRAND, layerId: null, isLive: true },
        }),
      );
    });

    it("says when deleting a layer deletes its design too", async () => {
      const { ctx, db } = ctxFor();
      db.customMap.count.mockResolvedValueOnce(1);
      await expect(caller(ctx).delete({ id: "L1" })).resolves.toEqual({
        id: "L1",
        deletedDesign: true,
      });
    });
  });

  it("deletes the brand's own layer", async () => {
    const { ctx, db } = ctxFor();
    await expect(caller(ctx).delete({ id: "L1" })).resolves.toEqual({
      id: "L1",
      deletedDesign: false,
    });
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

  it("/maps/base gives the base look, a brand's first with ?creatorId=", async () => {
    const look = { id: "M1", version: 2, has3d: true };
    const base = vi.fn(async (_input?: unknown) => look);
    const m = matchRoute("GET", "/maps/base");
    if (!m || typeof m === "string") throw new Error("no /maps/base route");
    const run = (query: Record<string, string | undefined>) =>
      m.route.handler({
        req: new Request("http://x/api/mobile/v1/maps/base"),
        params: {},
        query,
        body: undefined,
        caller: { maps: { base } } as never,
        session: null,
      });
    expect(await run({})).toBe(look);
    expect(base.mock.calls.at(-1)).toEqual([]);
    await run({ creatorId: "C1" });
    expect(base).toHaveBeenLastCalledWith({ creatorId: "C1" });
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

describe("a brand page's layer switches", () => {
  it("shows every drop when nothing is asked for (older app builds)", () => {
    expect(parseLayerShow(undefined)).toBeUndefined();
    expect(inLayerShow({ layer: { id: "a" } }, undefined)).toBe(true);
    expect(inLayerShow({ layer: null }, undefined)).toBe(true);
  });

  it('reads ?show=: "none" is the drops with no layer, the rest are layer ids', () => {
    expect(parseLayerShow("none, a,b,")).toEqual({ regular: true, ids: ["a", "b"] });
    expect(parseLayerShow("a")).toEqual({ regular: false, ids: ["a"] });
    // Every switch off: nothing.
    expect(parseLayerShow("")).toEqual({ regular: false, ids: [] });
  });

  it("keeps the drops in a layer that's on, and those with no layer only while regular is on", () => {
    const show = { regular: false, ids: ["a"] };
    expect(inLayerShow({ layer: { id: "a" } }, show)).toBe(true);
    expect(inLayerShow({ layer: { id: "b" } }, show)).toBe(false);
    expect(inLayerShow({ layer: null }, show)).toBe(false);
    expect(inLayerShow({}, { regular: true, ids: [] })).toBe(true);
  });

  it("the app's brand drops route passes ?show= on, and nothing without it", async () => {
    const call = async (query: Record<string, string | undefined>) => {
      const byBrand = vi.fn(async (_input: Record<string, unknown>) => ({}));
      const m = matchRoute("GET", "/brands/b1/pins");
      if (!m || typeof m === "string") throw new Error("no /brands/:id/pins route");
      await m.route.handler({
        req: new Request("http://x/api/mobile/v1/brands/b1/pins"),
        params: m.params,
        query,
        body: undefined,
        caller: { pins: { byBrand } } as never,
        session: null,
      });
      return byBrand.mock.calls[0]![0];
    };
    expect((await call({ tab: "live" })).layers).toBeUndefined();
    expect((await call({ tab: "live", show: "none,a" })).layers).toEqual({
      regular: true,
      ids: ["a"],
    });
  });
});
