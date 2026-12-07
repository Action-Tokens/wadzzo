import { describe, expect, it, vi } from "vitest";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

import { baseLook, embedMap, viewerMaps } from "../ar/routers/maps";

// Layer designs (docs/layers): maps are no longer switched between. Viewers get one base look,
// and the App Store build's GET /maps keeps its shape: the base look as its only, live map.

type Row = {
  id: string;
  platformId: string;
  creatorId: string | null;
  layerId: string | null;
  isLive: boolean;
  publishedBy: string | null;
};

const CLINTON = { id: "clintoncounty", isRoot: false };
const map = (over: Partial<Row> & { id: string }): Row => ({
  platformId: "clintoncounty",
  creatorId: null,
  layerId: null,
  isLive: true,
  publishedBy: "x",
  ...over,
});

/** A stand-in db that applies the where clauses the queries use. */
function dbWith(rows: Row[]) {
  const ok = (r: Row, w: Record<string, unknown>): boolean =>
    Object.entries(w).every(([k, v]) => {
      if (k === "OR") return (v as Record<string, unknown>[]).some((o) => ok(r, o));
      if (v && typeof v === "object" && "not" in v) return r[k as keyof Row] !== null;
      return (r as Record<string, unknown>)[k] === v;
    });
  return {
    creator: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id.startsWith("B") ? { platformId: "clintoncounty" } : null,
      ),
    },
    customMap: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        rows
          .filter((r) => ok(r, where))
          .map((r) => ({
            ...r,
            name: r.id,
            publishedVersion: 3,
            template: "wadzzo-3d",
            thumbnailUrl: null,
            creator: r.creatorId ? { name: "Brand", profileUrl: null } : null,
          })),
      ),
    },
  } as never;
}

const platformBase = map({ id: "PB" });
const brandBase = map({ id: "BB", creatorId: "B1" });
const layerDesign = map({ id: "LD", creatorId: "B1", layerId: "L1", isLive: false });
const draftBase = map({ id: "DB", publishedBy: null });
/** A published platform map that isn't the base look (an old switcher map). */
const otherPlatformMap = map({ id: "PX", isLive: false });
/** A brand's published layer design marked listed (old fan switcher rule). */
const listedDesign = { ...layerDesign, id: "LL", layerId: "L2", listed: true } as Row;

describe("GET /maps for older mobile builds", () => {
  it("returns only the platform's base look, as the live map that opens first", async () => {
    const out = await viewerMaps(
      dbWith([otherPlatformMap, platformBase, brandBase, layerDesign, listedDesign]),
      CLINTON,
    );
    expect(out.maps.map((m) => [m.id, m.isLive])).toEqual([["PB", true]]);
    expect(out.defaultId).toBe("PB");
  });

  it("is empty without a published base look", async () => {
    await expect(viewerMaps(dbWith([draftBase, layerDesign]), CLINTON)).resolves.toEqual({
      maps: [],
      defaultId: null,
    });
  });

  it("for a brand page: the brand's base look, else the platform's", async () => {
    const brandPage = await viewerMaps(
      dbWith([otherPlatformMap, platformBase, brandBase, layerDesign]),
      CLINTON,
      "B1",
    );
    expect(brandPage.maps.map((m) => m.id)).toEqual(["BB"]);
    expect(brandPage.defaultId).toBe("BB");
    expect((await viewerMaps(dbWith([platformBase]), CLINTON, "B1")).defaultId).toBe("PB");
  });
});

describe("baseLook", () => {
  it("is the platform's published base look, never a layer's design", async () => {
    await expect(baseLook(dbWith([layerDesign, platformBase]), CLINTON)).resolves.toEqual({
      id: "PB",
      version: 3,
      has3d: true,
    });
    await expect(baseLook(dbWith([layerDesign]), CLINTON)).resolves.toBeNull();
  });
});

describe("embedMap", () => {
  it("shows the brand's base look, else the platform's, else Default, whatever map was picked", async () => {
    await expect(
      embedMap(dbWith([platformBase, brandBase, layerDesign]), { creatorId: "B1", mapId: "LD" }),
    ).resolves.toMatchObject({ id: "BB" });
    await expect(embedMap(dbWith([platformBase]), { creatorId: "B1", mapId: null })).resolves.toMatchObject({
      id: "PB",
    });
    await expect(embedMap(dbWith([]), { creatorId: "B1", mapId: null })).resolves.toBeNull();
    await expect(embedMap(dbWith([brandBase]), { creatorId: null, mapId: null })).resolves.toBeNull();
  });
});
