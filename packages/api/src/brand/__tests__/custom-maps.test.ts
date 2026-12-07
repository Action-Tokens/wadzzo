import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@wadzzo/db";
import type { MapDoc, StyleSpecification } from "@wadzzo/map-style";

import type { customMapRouter } from "../routers/maps/custom-map";

// Custom maps (docs/map-editor): the real router, access rules and service, against an in-memory
// stand-in database that keeps the rows and the one-live-map-per-owner index.

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));
// Ask AI is tested in map-ai-access.test.ts; keep the OpenAI client out of this one.
vi.mock("../server/ai/openai", () => ({ withAiQuota: vi.fn() }));
vi.mock("@wadzzo/storage", () => ({
  getBucketName: () => "bucket",
  isOwnS3Url: (u: string) => u.startsWith("https://bucket.s3.amazonaws.com/"),
}));

const style = (): StyleSpecification => ({
  version: 8,
  sources: { composite: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" } },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#eee" } },
    {
      id: "water",
      type: "fill",
      source: "composite",
      "source-layer": "water",
      paint: { "fill-color": "#0af" },
    },
  ],
});
vi.mock("../lib/mapbox-styles", () => ({
  templateStyles: vi.fn(async () => ({ light: style(), dark: style() })),
}));

const WADZZO = { id: "wadzzo", name: "Wadzzo", isRoot: true, active: true };
const CLINTON = { id: "clintoncounty", name: "Clinton", isRoot: false, active: true };
type Site = typeof WADZZO;

// ── a tiny Prisma stand-in ────────────────────────────────────────────────────

type Row = Record<string, unknown>;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    if (k === "OR") return (cond as Row[]).some((w) => matches(row, w));
    if (k === "NOT") return !matches(row, cond as Row);
    if (k === "mapId_version") return matches(row, cond as Row);
    const v = row[k];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Row;
      if ("not" in c) return c.not === null ? v !== null && v !== undefined : v !== c.not;
      if ("in" in c) return (c.in as unknown[]).includes(v);
      if ("lte" in c) return (v as number) <= (c.lte as number);
    }
    return (v ?? null) === cond;
  });
}

function apply(row: Row, data: Row) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === "object" && "increment" in v)
      row[k] = (row[k] as number) + (v as { increment: number }).increment;
    else row[k] = v === Prisma.DbNull ? null : v;
  }
  row.updatedAt = new Date();
}

let seq = 0;
function makeDb(
  seed: {
    maps?: Row[];
    creators?: Row[];
    admins?: Record<string, Site>;
    links?: Row[];
    embeds?: Row[];
    layers?: Row[];
  } = {},
) {
  const maps: Row[] = (seed.maps ?? []).map((m) => ({
    description: null,
    listed: false,
    template: "streets",
    draft: doc(),
    draftRev: 0,
    draftUpdatedAt: new Date(0),
    published: null,
    publishedVersion: 0,
    publishedAt: null,
    publishedBy: null,
    isLive: false,
    thumbnailUrl: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...m,
  }));
  const versions: Row[] = [];
  const creators = seed.creators ?? [];
  const links = seed.links ?? [];
  const embeds = seed.embeds ?? [];
  const layers = seed.layers ?? [];

  const checkLive = () => {
    const live = maps
      .filter((m) => m.isLive)
      .map((m) => `${m.platformId as string}:${(m.creatorId as string | null) ?? ""}`);
    if (new Set(live).size !== live.length)
      throw new Prisma.PrismaClientKnownRequestError("unique", {
        code: "P2002",
        clientVersion: "test",
      });
  };
  const withCreator = (m: Row) => ({
    ...m,
    creator: m.creatorId ? { name: `Brand ${m.creatorId as string}`, profileUrl: null } : null,
    platform: { active: [WADZZO, CLINTON].find((p) => p.id === m.platformId)?.active ?? false },
  });

  const db = {
    maps,
    versions,
    admin: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const p = seed.admins?.[where.id];
        return p ? { id: where.id, platformId: p.id, platform: { isRoot: p.isRoot } } : null;
      }),
    },
    creator: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          creators.find((c) => c.id === where.id) ?? null,
      ),
    },
    platform: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          [WADZZO, CLINTON].find((p) => p.id === where.id) ?? null,
      ),
    },
    auditLog: { create: vi.fn() },
    customMap: {
      findUnique: vi.fn(async ({ where }: { where: Row }) => {
        const m = maps.find((r) => matches(r, where));
        return m ? withCreator(m) : null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Row } = {}) =>
        maps.filter((r) => matches(r, where)).map(withCreator),
      ),
      findFirst: vi.fn(async ({ where }: { where?: Row } = {}) => {
        const m = maps.find((r) => matches(r, where));
        return m ? withCreator(m) : null;
      }),
      count: vi.fn(
        async ({ where }: { where?: Row }) => maps.filter((r) => matches(r, where)).length,
      ),
      create: vi.fn(async ({ data }: { data: Row }) => {
        const row = {
          id: `m${++seq}`,
          draftRev: 0,
          draftUpdatedAt: new Date(),
          published: null,
          publishedVersion: 0,
          publishedAt: null,
          publishedBy: null,
          isLive: false,
          listed: false,
          thumbnailUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        maps.push(row);
        return { id: row.id };
      }),
      update: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const m = maps.find((r) => matches(r, where));
        if (!m)
          throw new Prisma.PrismaClientKnownRequestError("missing", {
            code: "P2025",
            clientVersion: "test",
          });
        apply(m, data);
        checkLive();
        return { ...m };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const rows = maps.filter((r) => matches(r, where));
        rows.forEach((r) => apply(r, data));
        checkLive();
        return { count: rows.length };
      }),
      delete: vi.fn(async ({ where }: { where: Row }) => {
        maps.splice(
          maps.findIndex((r) => matches(r, where)),
          1,
        );
      }),
    },
    customMapVersion: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        versions.push({ ...data, createdAt: new Date() });
      }),
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        versions.filter((r) => matches(r, where)),
      ),
      findUnique: vi.fn(
        async ({ where }: { where: Row }) => versions.find((r) => matches(r, where)) ?? null,
      ),
      deleteMany: vi.fn(async ({ where }: { where: Row }) => {
        const before = versions.length;
        for (let i = versions.length - 1; i >= 0; i--)
          if (matches(versions[i]!, where)) versions.splice(i, 1);
        return { count: before - versions.length };
      }),
    },
    pinLayer: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) => layers.find((l) => l.id === where.id) ?? null,
      ),
    },
    pinLayerMap: {
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        links
          .filter((l) => matches(l, where))
          .map((l) => ({
            layer: { _count: { maps: links.filter((x) => x.layerId === l.layerId).length } },
          })),
      ),
    },
    mapEmbed: {
      count: vi.fn(
        async ({ where }: { where: Row }) => embeds.filter((e) => matches(e, where)).length,
      ),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
  };
  return db;
}
type FakeDb = ReturnType<typeof makeDb>;

function doc(over: Partial<MapDoc> = {}): MapDoc {
  return {
    schema: 1,
    template: "streets",
    styles: { light: style(), dark: style() },
    drawings: [],
    ...over,
  };
}

// ── callers ───────────────────────────────────────────────────────────────────

const CREATORS = [
  { id: "BRAND_A", platformId: "clintoncounty", aprovalSend: true, approved: true },
  { id: "BRAND_B", platformId: "clintoncounty", aprovalSend: true, approved: true },
  { id: "BRAND_W", platformId: "wadzzo", aprovalSend: true, approved: true },
];
const ADMINS = { CLINTON_ADMIN: CLINTON, ROOT_ADMIN: WADZZO };
const seedMaps = () => [
  { id: "mA", platformId: "clintoncounty", creatorId: "BRAND_A", name: "A's map" },
  { id: "mB", platformId: "clintoncounty", creatorId: "BRAND_B", name: "B's map" },
  { id: "mP", platformId: "clintoncounty", creatorId: null, name: "Clinton map" },
  { id: "mW", platformId: "wadzzo", creatorId: null, name: "Wadzzo map" },
];

type Caller = ReturnType<typeof customMapRouter.createCaller>;
let factory: (ctx: never) => Caller;
beforeAll(async () => {
  const { createCallerFactory } = await import("../trpc");
  const { customMapRouter: router } = await import("../routers/maps/custom-map");
  factory = createCallerFactory(router);
});
function makeCaller(user: string, site: Site, db: FakeDb): Caller {
  return factory({ session: { user: { id: user } }, platform: site, db } as never);
}

let db: FakeDb;
beforeEach(() => {
  db = makeDb({ maps: seedMaps(), creators: CREATORS, admins: ADMINS });
});

const NOT_FOUND = { code: "NOT_FOUND" };

// ── permissions (§5.3) ────────────────────────────────────────────────────────

describe("who can open a map", () => {
  const cases: [string, string, Site, Record<string, boolean>][] = [
    ["a brand", "BRAND_A", CLINTON, { mA: true, mB: false, mP: false, mW: false }],
    ["another brand", "BRAND_B", CLINTON, { mA: false, mB: true, mP: false, mW: false }],
    ["the platform's admin", "CLINTON_ADMIN", CLINTON, { mA: true, mB: true, mP: true, mW: false }],
    [
      "a platform admin on the root site",
      "CLINTON_ADMIN",
      WADZZO,
      { mA: false, mB: false, mP: false, mW: false },
    ],
    [
      "a root admin on the root site",
      "ROOT_ADMIN",
      WADZZO,
      { mA: true, mB: true, mP: true, mW: true },
    ],
    [
      "a root admin on a partner's site",
      "ROOT_ADMIN",
      CLINTON,
      { mA: true, mB: true, mP: true, mW: false },
    ],
    ["a stranger", "NOBODY", CLINTON, { mA: false, mB: false, mP: false, mW: false }],
  ];
  it.each(cases)("%s", async (_label, user, site, expected) => {
    const c = makeCaller(user, site, db);
    for (const [id, allowed] of Object.entries(expected)) {
      const result = c.get({ id }).then(
        () => true,
        (e: { code: string }) => {
          expect(e).toMatchObject(NOT_FOUND);
          return false;
        },
      );
      expect(await result, `${user} → ${id}`).toBe(allowed);
    }
  });

  it("the same rule guards every write", async () => {
    const c = makeCaller("BRAND_B", CLINTON, db);
    for (const call of [
      () => c.rename({ id: "mA", name: "x" }),
      () => c.saveDraft({ id: "mA", rev: 0, doc: doc() }),
      () => c.publish({ id: "mA" }),
      () => c.setLive({ id: "mA" }),
      () => c.unpublish({ id: "mA" }),
      () => c.revert({ id: "mA", version: 1 }),
      () => c.delete({ id: "mA" }),
      () => c.versions({ id: "mA" }),
    ])
      await expect(call()).rejects.toMatchObject(NOT_FOUND);
    expect(db.maps.find((m) => m.id === "mA")!.name).toBe("A's map");
  });
});

describe("creating", () => {
  it("a brand makes its own map from a template", async () => {
    const { id } = await makeCaller("BRAND_A", CLINTON, db).create({
      name: " Night ",
      template: "streets",
      owner: "me",
    });
    expect(db.maps.find((m) => m.id === id)).toMatchObject({
      creatorId: "BRAND_A",
      platformId: "clintoncounty",
      name: "Night",
      template: "streets",
    });
  });

  it("only admins make platform maps; a root admin picks the platform", async () => {
    await expect(
      makeCaller("BRAND_A", CLINTON, db).create({ name: "x", owner: "platform" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const local = await makeCaller("CLINTON_ADMIN", CLINTON, db).create({
      name: "x",
      owner: "platform",
      platformId: "wadzzo",
    });
    expect(db.maps.find((m) => m.id === local.id)).toMatchObject({
      platformId: "clintoncounty",
      creatorId: null,
    });
    const root = await makeCaller("ROOT_ADMIN", WADZZO, db).create({
      name: "y",
      owner: "platform",
      platformId: "clintoncounty",
    });
    expect(db.maps.find((m) => m.id === root.id)).toMatchObject({
      platformId: "clintoncounty",
      creatorId: null,
    });
  });

  it("an admin makes a map for a brand on their platform, not another's", async () => {
    const made = await makeCaller("CLINTON_ADMIN", CLINTON, db).create({
      name: "x",
      owner: { creatorId: "BRAND_B" },
    });
    expect(db.maps.find((m) => m.id === made.id)).toMatchObject({ creatorId: "BRAND_B" });
    await expect(
      makeCaller("CLINTON_ADMIN", CLINTON, db).create({
        name: "x",
        owner: { creatorId: "BRAND_W" },
      }),
    ).rejects.toMatchObject(NOT_FOUND);
    await expect(
      makeCaller("BRAND_A", CLINTON, db).create({ name: "x", owner: { creatorId: "BRAND_B" } }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("duplicates a map the caller can edit", async () => {
    const { id } = await makeCaller("BRAND_A", CLINTON, db).create({
      name: "Copy",
      owner: "me",
      fromMapId: "mA",
    });
    expect(db.maps.find((m) => m.id === id)!.draft).toEqual(doc());
    await expect(
      makeCaller("BRAND_A", CLINTON, db).create({ name: "Copy", owner: "me", fromMapId: "mB" }),
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it("stops at 20 maps per brand", async () => {
    db = makeDb({
      maps: Array.from({ length: 20 }, (_, i) => ({
        id: `x${i}`,
        platformId: "clintoncounty",
        creatorId: "BRAND_A",
        name: "x",
      })),
      creators: CREATORS,
    });
    await expect(
      makeCaller("BRAND_A", CLINTON, db).create({ name: "one more", owner: "me" }),
    ).rejects.toThrow(/up to 20/);
  });

  it("refuses an imported style with a foreign tile URL", async () => {
    const bad = {
      ...style(),
      sources: { t: { type: "raster", tiles: ["https://track.example/{z}/{x}/{y}"] } },
      layers: [],
    };
    await expect(
      makeCaller("BRAND_A", CLINTON, db).create({ name: "x", owner: "me", importStyle: bad }),
    ).rejects.toThrow(/Only Mapbox/);
  });
});

describe("lists", () => {
  it("a brand lists its own maps; an admin every map on the platform", async () => {
    expect((await makeCaller("BRAND_A", CLINTON, db).list()).map((m) => m.id)).toEqual(["mA"]);
    expect(
      (await makeCaller("CLINTON_ADMIN", CLINTON, db).list({ owner: "platform" })).map((m) => m.id),
    ).toEqual(["mP"]);
    expect(
      (await makeCaller("CLINTON_ADMIN", CLINTON, db).list({ owner: "all" }))
        .map((m) => m.id)
        .sort(),
    ).toEqual(["mA", "mB", "mP"]);
    await expect(makeCaller("BRAND_A", CLINTON, db).list({ owner: "all" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("`available` offers a brand its maps and the platform's published ones (P2)", async () => {
    db.maps.find((m) => m.id === "mP")!.publishedBy = "CLINTON_ADMIN";
    const r = await makeCaller("BRAND_A", CLINTON, db).available();
    expect(r.mine.map((m) => m.id)).toEqual(["mA"]);
    expect(r.platform.map((m) => m.id)).toEqual(["mP"]);
  });
});

// ── drafts, publishing, live ──────────────────────────────────────────────────

describe("drafts", () => {
  it("saves with the current rev and refuses a stale one (conflict), unless forced", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    expect(
      await c.saveDraft({
        id: "mA",
        rev: 0,
        doc: doc({ view: { center: [90, 23], zoom: 3, pitch: 0, bearing: 0 } }),
      }),
    ).toEqual({ rev: 1 });
    await expect(c.saveDraft({ id: "mA", rev: 0, doc: doc() })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await c.saveDraft({ id: "mA", rev: 0, doc: doc(), force: true })).toEqual({ rev: 2 });
  });

  it("refuses a doc that isn't a MapDoc or is unsafe", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    await expect(c.saveDraft({ id: "mA", rev: 0, doc: { schema: 9 } })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const d = doc();
    d.styles.light.layers.push({ id: "wz-pins", type: "background" });
    await expect(c.saveDraft({ id: "mA", rev: 0, doc: d })).rejects.toThrow(/reserved/);
  });
});

describe("publishing", () => {
  it("publishes v1, v2… keeping each version, and can make it live", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    expect(await c.publish({ id: "mA", note: "first" })).toMatchObject({
      version: 1,
      isLive: false,
    });
    expect(await c.publish({ id: "mA", setLive: true })).toMatchObject({
      version: 2,
      isLive: true,
    });
    const row = db.maps.find((m) => m.id === "mA")!;
    expect(row).toMatchObject({ publishedVersion: 2, isLive: true, publishedBy: "BRAND_A" });
    expect((row.published as { light: { layers: unknown[] } }).light.layers).toHaveLength(2);
    expect((await c.versions({ id: "mA" })).map((v) => v.version).sort()).toEqual([1, 2]);
  });

  it("is blocked while the draft has style errors", async () => {
    const bad = doc();
    (bad.styles.dark.layers[1] as { paint: Record<string, unknown> }).paint["fill-color"] = 7;
    db.maps.find((m) => m.id === "mA")!.draft = bad;
    const c = makeCaller("BRAND_A", CLINTON, db);
    expect((await c.validate({ id: "mA" })).errors).toEqual([
      expect.objectContaining({ theme: "dark", path: "layers[1].paint.fill-color" }),
    ]);
    await expect(c.publish({ id: "mA" })).rejects.toThrow(/Fix 1 style error/);
    expect(db.maps.find((m) => m.id === "mA")!.publishedVersion).toBe(0);
  });

  it("refuses a thumbnail that isn't in our bucket", async () => {
    await expect(
      makeCaller("BRAND_A", CLINTON, db).publish({
        id: "mA",
        thumbnailUrl: "https://evil.example/t.png",
      }),
    ).rejects.toThrow(/thumbnail/);
  });

  it("keeps the newest 50 versions", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    for (let i = 0; i < 52; i++) await c.publish({ id: "mA" });
    const kept = db.versions.map((v) => v.version as number);
    expect(kept).toHaveLength(50);
    expect(Math.min(...kept)).toBe(3);
    expect(Math.max(...kept)).toBe(52);
  });

  it("logs admin changes to someone else's map, not a brand's own", async () => {
    await makeCaller("BRAND_A", CLINTON, db).publish({ id: "mA" });
    expect(db.auditLog.create).not.toHaveBeenCalled();
    await makeCaller("CLINTON_ADMIN", CLINTON, db).publish({ id: "mA" });
    expect(db.auditLog.create.mock.calls[0]).toMatchObject([
      { data: { action: "customMap.publish", entityId: "mA" } },
    ]);
  });
});

describe("the live map", () => {
  it("one per owner: making another live unsets the first", async () => {
    const admin = makeCaller("CLINTON_ADMIN", CLINTON, db);
    const second = await admin.create({ name: "two", owner: "platform" });
    await admin.publish({ id: "mP", setLive: true });
    await admin.publish({ id: second.id });
    await admin.setLive({ id: second.id });
    expect(db.maps.filter((m) => m.isLive).map((m) => m.id)).toEqual([second.id]);
    // Another owner's live map is untouched.
    await makeCaller("BRAND_A", CLINTON, db).publish({ id: "mA", setLive: true });
    expect(
      db.maps
        .filter((m) => m.isLive)
        .map((m) => m.id)
        .sort(),
    ).toEqual([second.id, "mA"].sort());
  });

  it("must be published; unpublishing keeps the base look (it just shows nothing); clearLive goes back to Default", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    await expect(c.setLive({ id: "mA" })).rejects.toThrow(/Publish the map/);
    await c.publish({ id: "mA", setLive: true });
    await c.unpublish({ id: "mA" });
    expect(db.maps.find((m) => m.id === "mA")).toMatchObject({ isLive: true, published: null });
    await c.publish({ id: "mA", setLive: true });
    await c.clearLive({ owner: "me" });
    expect(db.maps.find((m) => m.id === "mA")!.isLive).toBe(false);
  });

  it("retries once when two set-live calls race (the unique index)", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    await c.publish({ id: "mA" });
    const real = db.$transaction.getMockImplementation()!;
    db.$transaction
      .mockImplementationOnce(() =>
        Promise.reject(
          new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "t" }),
        ),
      )
      .mockImplementation(real);
    await expect(c.setLive({ id: "mA" })).resolves.toMatchObject({ isLive: true });
  });
});

describe("revert and delete", () => {
  it("revert copies a version into the draft without publishing", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    await c.publish({ id: "mA" });
    await c.saveDraft({ id: "mA", rev: 0, doc: doc({ template: "outdoors" }) });
    expect(await c.revert({ id: "mA", version: 1 })).toEqual({ rev: 2 });
    expect((db.maps.find((m) => m.id === "mA")!.draft as MapDoc).template).toBe("streets");
    expect(db.maps.find((m) => m.id === "mA")!.publishedVersion).toBe(1);
    await expect(c.revert({ id: "mA", version: 9 })).rejects.toMatchObject(NOT_FOUND);
  });

  it("delete preview counts layers that go back to All maps and embeds that fall back", async () => {
    db = makeDb({
      maps: seedMaps(),
      creators: CREATORS,
      links: [
        { layerId: "L1", mapId: "mA" },
        { layerId: "L2", mapId: "mA" },
        { layerId: "L2", mapId: "mP" },
      ],
      embeds: [{ id: "e1", mapId: "mA" }],
    });
    const c = makeCaller("BRAND_A", CLINTON, db);
    expect(await c.deletePreview({ id: "mA" })).toEqual({
      affectedLayers: 1,
      linkedLayers: 2,
      affectedEmbeds: 1,
      isLive: false,
    });
    await c.delete({ id: "mA" });
    expect(db.maps.map((m) => m.id)).not.toContain("mA");
  });
});

// ── viewers ───────────────────────────────────────────────────────────────────

describe("viewer maps and the style endpoint", () => {
  const published = (over: Row) => ({
    publishedBy: "x",
    publishedVersion: 3,
    published: {
      light: { version: 8, sources: {}, layers: [], name: "L" },
      dark: { version: 8, sources: {}, layers: [], name: "D" },
    },
    ...over,
  });

  beforeEach(() => {
    db = makeDb({
      creators: CREATORS,
      maps: [
        published({
          id: "p1",
          platformId: "clintoncounty",
          creatorId: null,
          name: "City",
          isLive: true,
        }),
        published({ id: "p2", platformId: "clintoncounty", creatorId: null, name: "Parks" }),
        { id: "p3", platformId: "clintoncounty", creatorId: null, name: "Draft" },
        published({
          id: "b1",
          platformId: "clintoncounty",
          creatorId: "BRAND_A",
          name: "Listed",
          listed: true,
        }),
        published({
          id: "b2",
          platformId: "clintoncounty",
          creatorId: "BRAND_A",
          name: "Unlisted",
          isLive: true,
        }),
        published({ id: "w1", platformId: "wadzzo", creatorId: null, name: "Wadzzo" }),
      ],
    });
  });

  it("the fan map gets only the platform's base look (layer designs)", async () => {
    const { viewerMaps } = await import("../../ar/routers/maps");
    const r = await viewerMaps(db as never, CLINTON);
    expect(r.maps.map((m) => m.id)).toEqual(["p1"]);
    expect(r.defaultId).toBe("p1");
  });

  it("a brand gets its own base look first; another platform's brand gets nothing here", async () => {
    const { viewerMaps } = await import("../../ar/routers/maps");
    const r = await viewerMaps(db as never, CLINTON, "BRAND_A");
    expect(r.maps.map((m) => m.id)).toEqual(["b2"]);
    expect(r.defaultId).toBe("b2");
    expect((await viewerMaps(db as never, CLINTON, "BRAND_W")).maps).toEqual([]);
  });

  it("serves a published style only in scope, for an active platform", async () => {
    const { readMapStyle } = await import("../../ar/rest/map-style");
    expect(await readMapStyle(db as never, CLINTON, "p1", "dark")).toMatchObject({
      style: { name: "D" },
      version: 3,
    });
    expect(await readMapStyle(db as never, CLINTON, "p3", "light")).toBeNull();
    expect(await readMapStyle(db as never, CLINTON, "w1", "light")).toBeNull();
    expect(await readMapStyle(db as never, WADZZO, "w1", "light")).not.toBeNull();
    expect(await readMapStyle(db as never, CLINTON, "p1", "sepia")).toBeNull();
    CLINTON.active = false;
    try {
      expect(await readMapStyle(db as never, CLINTON, "p1", "light")).toBeNull();
    } finally {
      CLINTON.active = true;
    }
  });
});

describe("layer ↔ map links (P2)", () => {
  it("a brand's layer can use its own maps and its platform's, nothing else", async () => {
    const { checkLayerMaps } = await import("../lib/custom-map-access");
    const layer = { creatorId: "BRAND_A", platformId: "clintoncounty" };
    // Unpublished maps can't get new layers; links the layer already has are kept.
    await expect(checkLayerMaps(db as never, layer, ["mA"])).rejects.toThrow(
      /Publish "A's map" first/,
    );
    expect(await checkLayerMaps(db as never, layer, ["mA"], ["mA"])).toEqual(["mA"]);
    for (const m of db.maps) m.publishedBy = "x";
    expect(await checkLayerMaps(db as never, layer, ["mA", "mP", "mA"])).toEqual(["mA", "mP"]);
    expect(await checkLayerMaps(db as never, layer, [])).toEqual([]);
    await expect(checkLayerMaps(db as never, layer, ["mB"])).rejects.toThrow(/own maps/);
    await expect(checkLayerMaps(db as never, layer, ["mW"])).rejects.toThrow(/own maps/);
    await expect(checkLayerMaps(db as never, layer, ["gone"])).rejects.toThrow(/own maps/);
  });
});

describe("layer designs", () => {
  const LAYERS = [
    { id: "LA", creatorId: "BRAND_A", platformId: "clintoncounty", name: "Hospitals" },
    { id: "LB", creatorId: "BRAND_B", platformId: "clintoncounty", name: "Schools" },
  ];
  beforeEach(() => {
    db = makeDb({ maps: seedMaps(), creators: CREATORS, admins: ADMINS, layers: LAYERS });
  });

  it("creates a design for the brand's own layer", async () => {
    const { id } = await makeCaller("BRAND_A", CLINTON, db).create({
      name: "Hospitals",
      for: { layerId: "LA" },
    });
    expect(db.maps.find((m) => m.id === id)).toMatchObject({
      layerId: "LA",
      creatorId: "BRAND_A",
      platformId: "clintoncounty",
      isLive: false,
    });
  });

  it("refuses a second design for the same layer", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    await c.create({ name: "one", for: { layerId: "LA" } });
    await expect(c.create({ name: "two", for: { layerId: "LA" } })).rejects.toThrow(
      /already has a map design/,
    );
  });

  it("refuses another brand's layer", async () => {
    await expect(
      makeCaller("BRAND_A", CLINTON, db).create({ name: "x", for: { layerId: "LB" } }),
    ).rejects.toThrow();
    expect(db.maps.some((m) => m.layerId === "LB")).toBe(false);
  });

  it("an admin designs a brand's layer on their platform", async () => {
    const { id } = await makeCaller("CLINTON_ADMIN", CLINTON, db).create({
      name: "x",
      for: { layerId: "LB" },
    });
    expect(db.maps.find((m) => m.id === id)).toMatchObject({ layerId: "LB", creatorId: "BRAND_B" });
  });

  it("creates the base look as the owner's live map", async () => {
    const { id } = await makeCaller("BRAND_A", CLINTON, db).create({
      name: "Base",
      for: { base: true },
    });
    expect(db.maps.find((m) => m.id === id)).toMatchObject({
      creatorId: "BRAND_A",
      isLive: true,
      layerId: null,
    });
  });

  it("refuses a second base look", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    await c.create({ name: "one", for: { base: true } });
    await expect(c.create({ name: "two", for: { base: true } })).rejects.toThrow(
      /already have a base look/,
    );
  });

  it("`get` names the layer, or says it's the base look", async () => {
    const c = makeCaller("BRAND_A", CLINTON, db);
    const layer = await c.create({ name: "h", for: { layerId: "LA" } });
    const base = await c.create({ name: "b", for: { base: true } });
    expect(await c.get({ id: layer.id })).toMatchObject({
      layer: { id: "LA", name: "Hospitals" },
      isBase: false,
    });
    expect(await c.get({ id: base.id })).toMatchObject({ layer: null, isBase: true });
  });
});

describe("finding a base look", () => {
  it("gives the platform's base look to its admins, or null; brands can't ask for it", async () => {
    const admin = makeCaller("CLINTON_ADMIN", CLINTON, db);
    await expect(admin.baseId({ owner: "platform" })).resolves.toBeNull();
    const { id } = await admin.create({ name: "Base", owner: "platform", for: { base: true } });
    await expect(admin.baseId({ owner: "platform" })).resolves.toBe(id);
    await expect(makeCaller("BRAND_A", CLINTON, db).baseId({ owner: "platform" })).rejects.toThrow();
  });
});
