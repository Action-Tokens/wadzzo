import { describe, expect, it, vi } from "vitest";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

import { embedMap } from "../ar/routers/maps";

type MapRow = {
  id: string;
  creatorId: string | null;
  isLive: boolean;
  publishedVersion: number;
  template: string;
};

/** A stand-in db: `rows` are the published maps on the brand's platform. */
function dbWith(rows: MapRow[], brand: { platformId: string } | null = { platformId: "wadzzo" }) {
  return {
    creator: { findUnique: vi.fn(async () => brand) },
    customMap: {
      findMany: vi.fn(async ({ where }: { where: { OR: { creatorId: string | null }[] } }) =>
        rows.filter((r) => where.OR.some((o) => o.creatorId === r.creatorId)),
      ),
    },
  } as never;
}

const BRAND = "GBRAND";
const own = { id: "own", creatorId: BRAND, isLive: false, publishedVersion: 3, template: "light" };
const ownLive = {
  id: "own-live",
  creatorId: BRAND,
  isLive: true,
  publishedVersion: 2,
  template: "wadzzo-3d",
};
const platformLive = {
  id: "plat",
  creatorId: null,
  isLive: true,
  publishedVersion: 7,
  template: "standard",
};

describe("embedMap (docs/map-editor §7.3)", () => {
  it("shows the map the brand picked", async () => {
    await expect(
      embedMap(dbWith([own, ownLive, platformLive]), { creatorId: BRAND, mapId: "own" }),
    ).resolves.toEqual({ id: "own", version: 3, has3d: false });
  });

  it("without a pick: the brand's live map, else its platform's", async () => {
    await expect(
      embedMap(dbWith([ownLive, platformLive]), { creatorId: BRAND, mapId: null }),
    ).resolves.toEqual({ id: "own-live", version: 2, has3d: true });
    await expect(
      embedMap(dbWith([platformLive]), { creatorId: BRAND, mapId: null }),
    ).resolves.toEqual({ id: "plat", version: 7, has3d: true });
  });

  it("a picked map that's gone or unpublished falls back to the live one", async () => {
    await expect(embedMap(dbWith([ownLive]), { creatorId: BRAND, mapId: "gone" })).resolves.toEqual(
      { id: "own-live", version: 2, has3d: true },
    );
  });

  it("Default when there's no map, no brand or no owner", async () => {
    await expect(embedMap(dbWith([]), { creatorId: BRAND, mapId: null })).resolves.toBeNull();
    await expect(
      embedMap(dbWith([ownLive], null), { creatorId: BRAND, mapId: null }),
    ).resolves.toBeNull();
    await expect(embedMap(dbWith([ownLive]), { creatorId: null, mapId: null })).resolves.toBeNull();
  });
});
