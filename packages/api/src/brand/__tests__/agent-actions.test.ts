import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Actions from "../server/agent/actions";

// Carrying out confirmed proposals (src/server/agent/actions.ts) against a stand-in database.
vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));
vi.mock("~/server/image-optimizer", () => ({
  createOptimizedImage: vi.fn(async () => "optimized"),
}));
const taskClient = { enqueue: vi.fn(async () => ({ jobId: "task-1" })) };
vi.mock("../lib/jobs", () => ({ jobQueue: () => taskClient }));
const hotspotClient = {
  pause: vi.fn(),
  resume: vi.fn(),
  delete: vi.fn(),
  update: vi.fn(),
  create: vi.fn(async () => ({ hotspotId: "h_new" })),
};
vi.mock("../server/hotspots", () => ({ hotspots: () => hotspotClient }));

type Exec = typeof Actions.executeAction;
let executeAction: Exec;
let executeForBrands: typeof Actions.executeForBrands;
beforeAll(async () => {
  ({ executeAction, executeForBrands } = await import("../server/agent/actions"));
});

const BRAND = { creatorId: "BRAND_A", platformId: "clintoncounty" };

function makeDb() {
  let self: unknown = null;
  const db = {
    locationGroup: {
      // no pin is a hunt's spot, unless a test says so
      findFirst: vi.fn(async (): Promise<unknown> => null),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async () => [
        {
          id: "p1",
          image: null,
          startDate: new Date("2026-01-01"),
          endDate: new Date("2026-12-31"),
          limit: 10,
          remaining: 4,
        },
      ]),
      update: vi.fn(async (_q: { data: Record<string, unknown> }) => ({})),
    },
    location: { updateMany: vi.fn(async () => ({ count: 1 })) },
    pinShape: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; creatorId: string } }) =>
        where.id === "shape_own" && where.creatorId === "BRAND_A" ? { id: "shape_own" } : null,
      ),
    },
    locationGroupJob: {
      create: vi.fn(async (_q: { data: Record<string, unknown> }) => ({
        id: "lgj_1",
      })),
    },
    hotspot: {
      findFirst: vi.fn(async ({ where }: { where: { creatorId: string } }) =>
        where.creatorId === "BRAND_A" ? { id: "h1" } : null,
      ),
    },
    creatorEvent: {
      create: vi.fn(async (_q: { data: Record<string, unknown> }) => ({
        id: "ev_1",
      })),
      findFirst: vi.fn(async () => null),
      deleteMany: vi.fn(async () => ({ count: 0 })),
      update: vi.fn(async () => ({})),
    },
    creatorAnnouncement: {
      create: vi.fn(async () => ({ id: "an_1" })),
      findFirst: vi.fn(async () => null),
      deleteMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(self)),
  };
  self = db;
  return db;
}
let db: ReturnType<typeof makeDb>;
beforeEach(() => {
  db = makeDb();
  vi.clearAllMocks();
});
const run = (action: Parameters<Exec>[2], edits?: Parameters<Exec>[3]) =>
  executeAction(db as never, BRAND, action, edits);

const place = (key: string, title = `Place ${key}`) => ({
  key,
  title,
  lat: 41.8,
  lng: -90.2,
  kind: "place" as const,
  address: "Clinton, IA",
});
const defaults = {
  type: "LANDMARK" as const,
  startDate: "2026-10-10",
  endDate: "2026-11-10",
  autoCollect: false,
  pinNumber: 1,
  radius: 2,
  collectionLimit: 999_999,
  grouping: "per-location" as const,
};

describe("create_pins", () => {
  it("queues only the places the person kept, for the acting brand, with one attempt", async () => {
    const r = await run(
      {
        type: "create_pins",
        items: [place("a"), place("b"), place("c")],
        defaults,
      },
      { keep: ["a", "c"] },
    );
    expect(r.pinJobId).toBe("lgj_1");
    expect(db.locationGroupJob.create.mock.calls[0]![0].data).toMatchObject({
      creatorId: "BRAND_A",
      total: 2,
    });
    const [type, creatorId, payload, attempts] = taskClient.enqueue.mock.calls[0] as unknown as [
      string,
      string,
      { pins: { id: string }[]; creatorId: string },
      number,
    ];
    expect([type, creatorId, payload.creatorId, attempts]).toEqual([
      "create_pins",
      "BRAND_A",
      "BRAND_A",
      1,
    ]);
    expect(payload.pins.map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("uses the person's edited settings, validated", async () => {
    await run(
      { type: "create_pins", items: [place("a")], defaults },
      { defaults: { pinNumber: 3, autoCollect: true } },
    );
    const payload = (
      taskClient.enqueue.mock.calls[0] as unknown as [string, string, { pinOptions: object }]
    )[2];
    expect(payload.pinOptions).toEqual({
      autoCollect: true,
      groupingMode: "per-location",
      pinNumber: 3,
    });

    await expect(
      run(
        { type: "create_pins", items: [place("a")], defaults },
        { defaults: { endDate: "2026-01-01" } },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(
      run({ type: "create_pins", items: [place("a")], defaults }, { keep: [] }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("passes the collect game on, and refuses one that doesn't exist", async () => {
    const action = (collectGame: string) => ({
      type: "create_pins" as const,
      items: [place("a")],
      defaults: { ...defaults, collectGame },
    });
    await run(action("safe"), { defaults: { collectGame: "plinko" } });
    const payload = (
      taskClient.enqueue.mock.calls[0] as unknown as [string, string, { pinOptions: object }]
    )[2];
    expect(payload.pinOptions).toMatchObject({ collectGame: "plinko" });
    await expect(run(action("chess"))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("keeps an event's own dates", async () => {
    const event = {
      ...place("e"),
      kind: "event" as const,
      startDate: "2026-12-01",
      endDate: "2026-12-02",
    };
    await run({ type: "create_pins", items: [event], defaults });
    const pin = (
      taskClient.enqueue.mock.calls[0] as unknown as [
        string,
        string,
        { pins: { startDate: string; endDate: string }[] },
      ]
    )[2].pins[0]!;
    expect(pin.startDate.slice(0, 10)).toBe("2026-12-01");
    expect(new Date(pin.endDate) > new Date("2026-12-02")).toBe(true);
  });
});

describe("pin shapes on a proposal", () => {
  type Payload = { pinOptions: { look?: Record<string, unknown> } };
  const queued = () =>
    (taskClient.enqueue.mock.calls[0] as unknown as [string, string, Payload])[2];
  const create = (look?: { shape: string; fill?: "BRAND" | "PIN" | "NONE"; color?: string }) =>
    run({ type: "create_pins", items: [place("a")], defaults: { ...defaults, look } });

  it("draws the new pins with a built-in shape, handing the task server ready columns", async () => {
    await create({ shape: "star", fill: "NONE", color: "#111827" });
    expect(queued().pinOptions.look).toEqual({
      markerShape: "star",
      pinShapeId: null,
      markerFill: "NONE",
      markerColor: "#111827",
      markerImageFit: null,
      markerAutoBadge: true,
    });
  });

  it("draws them with one of the brand's own shapes", async () => {
    await create({ shape: "shape_own" });
    expect(queued().pinOptions.look).toMatchObject({ pinShapeId: "shape_own", markerShape: null });
  });

  it("refuses another brand's shape, and queues nothing", async () => {
    await expect(create({ shape: "shape_of_someone_else" })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    expect(taskClient.enqueue).not.toHaveBeenCalled();
    expect(db.locationGroupJob.create).not.toHaveBeenCalled();
  });

  it("sends no look when none was chosen, so the default look applies", async () => {
    await create();
    expect(queued().pinOptions).not.toHaveProperty("look");
  });

  it("uses the shape the person picked on the card over the agent's suggestion", async () => {
    await run(
      {
        type: "create_pins",
        items: [place("a")],
        defaults: { ...defaults, look: { shape: "star" } },
      },
      { defaults: { look: { shape: "shape_own" } } },
    );
    expect(queued().pinOptions.look).toMatchObject({ pinShapeId: "shape_own" });
  });

  it("changes the shape of existing pins, only to a shape the brand has", async () => {
    await run({
      type: "update_pins",
      pins: [{ id: "p1", title: "x" }],
      changes: { look: { shape: "hexagon", fill: "NONE" } },
    });
    expect(db.locationGroup.update.mock.calls[0]![0].data).toMatchObject({
      markerShape: "hexagon",
      pinShapeId: null,
      markerFill: "NONE",
    });

    await expect(
      run({
        type: "update_pins",
        pins: [{ id: "p1", title: "x" }],
        changes: { look: { shape: "shape_of_someone_else" } },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("leaves a pin's look alone when an edit doesn't mention it", async () => {
    await run({
      type: "update_pins",
      pins: [{ id: "p1", title: "x" }],
      changes: { collectionLimit: 20 },
    });
    expect(db.locationGroup.update.mock.calls[0]![0].data).not.toHaveProperty("markerShape");
    expect(db.locationGroup.update.mock.calls[0]![0].data).not.toHaveProperty("pinShapeId");
  });

  it("applies a shape to a new hotspot and to an existing one", async () => {
    const hotspot = {
      title: "Riverfront",
      lat: 41.84,
      lng: -90.19,
      radiusMetres: 400,
      type: "LANDMARK" as const,
      startDate: "2026-10-10",
      endDate: "2027-01-10",
      dropEveryDays: 7,
      pinDurationDays: 7,
      pinNumber: 1,
      collectionLimit: 999_999,
      autoCollect: false,
    };
    await run({ type: "create_hotspot", hotspot: { ...hotspot, look: { shape: "shape_own" } } });
    const created = hotspotClient.create.mock.calls[0] as unknown as [
      string,
      { look?: Record<string, unknown> },
    ];
    expect(created[0]).toBe("BRAND_A");
    expect(created[1].look).toMatchObject({ pinShapeId: "shape_own" });

    await run({
      type: "update_hotspot",
      hotspot: { id: "h1", title: "x" },
      changes: { look: { shape: "shield" } },
    });
    const updated = hotspotClient.update.mock.calls[0] as unknown as [
      string,
      string,
      { look?: Record<string, unknown> },
    ];
    expect(updated.slice(0, 2)).toEqual(["BRAND_A", "h1"]);
    expect(updated[2].look).toMatchObject({ markerShape: "shield" });

    await expect(
      run({ type: "create_hotspot", hotspot: { ...hotspot, look: { shape: "nope" } } }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("pin edits and deletes", () => {
  it("only touch the acting brand's pins", async () => {
    await run({
      type: "hide_pins",
      pins: [
        { id: "p1", title: "x" },
        { id: "OTHER", title: "y" },
      ],
    });
    expect(db.locationGroup.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["p1", "OTHER"] }, creatorId: "BRAND_A" },
      data: { hidden: true },
    });

    await run({
      type: "update_pins",
      pins: [{ id: "p1", title: "x" }],
      changes: { collectionLimit: 20 },
    });
    expect(db.locationGroup.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ["p1"] }, creatorId: "BRAND_A", hidden: false },
      }),
    );
    // 6 already collected: 20 − 6 = 14 left.
    expect(db.locationGroup.update.mock.calls[0]![0].data).toMatchObject({
      limit: 20,
      remaining: 14,
    });
  });

  it("leave a hunt's spots alone", async () => {
    const pins = [{ id: "p1", title: "x" }];
    db.locationGroup.findFirst.mockResolvedValue({ title: "x", huntOwner: { title: "The Hunt" } });
    await expect(run({ type: "hide_pins", pins })).rejects.toThrow(/spot of the hunt “The Hunt”/);
    await expect(run({ type: "update_pins", pins, changes: { title: "New" } })).rejects.toThrow(
      /spot of the hunt/,
    );
    expect(db.locationGroup.updateMany).not.toHaveBeenCalled();
    expect(db.locationGroup.update).not.toHaveBeenCalled();
  });

  it("reject dates that would end a pin before it starts", async () => {
    await expect(
      run({
        type: "update_pins",
        pins: [{ id: "p1", title: "x" }],
        changes: { endDate: "2025-01-01" },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("hotspots", () => {
  it("are only changed when they belong to the acting brand", async () => {
    await run({
      type: "hotspot_state",
      hotspot: { id: "h1", title: "x" },
      op: "pause",
    });
    expect(hotspotClient.pause).toHaveBeenCalledWith("BRAND_A", "h1");

    db.hotspot.findFirst.mockResolvedValue(null);
    await expect(
      run({
        type: "hotspot_state",
        hotspot: { id: "h_other", title: "x" },
        op: "delete",
      }),
    ).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
    expect(hotspotClient.delete).not.toHaveBeenCalled();
  });

  it("are created as a circle for the acting brand", async () => {
    const hotspot = {
      title: "Riverfront",
      lat: 41.84,
      lng: -90.19,
      radiusMetres: 400,
      type: "LANDMARK" as const,
      startDate: "2026-10-10",
      endDate: "2027-01-10",
      dropEveryDays: 7,
      pinDurationDays: 7,
      pinNumber: 1,
      collectionLimit: 999_999,
      autoCollect: false,
    };
    await run({ type: "create_hotspot", hotspot });
    expect(hotspotClient.create).toHaveBeenCalledWith(
      "BRAND_A",
      expect.objectContaining({ hotspotShape: "circle", creatorId: "BRAND_A" }),
    );
  });
});

describe("events and announcements", () => {
  it("are created with the form's rules, on the brand's platform", async () => {
    await run({
      type: "create_event",
      event: {
        title: "Harvest fair",
        description: "Fun",
        startDate: "2026-11-01T10:00:00Z",
        endDate: "2026-11-01T16:00:00Z",
      },
    });
    expect(db.creatorEvent.create.mock.calls[0]![0].data).toMatchObject({
      creatorId: "BRAND_A",
      platformId: "clintoncounty",
      title: "Harvest fair",
    });

    await expect(
      run({
        type: "create_event",
        event: {
          title: "x",
          description: "Fun",
          startDate: "2026-11-01T10:00:00Z",
          endDate: "2026-11-01T16:00:00Z",
        },
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await expect(
      run({
        type: "create_announcement",
        announcement: {
          title: "Hello",
          body: "Hi",
          pinned: false,
          ctaLabel: "Go",
        },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("of another brand can't be edited or deleted", async () => {
    await expect(
      run({
        type: "update_event",
        event: { id: "ev_other", title: "x" },
        changes: { title: "Mine now" },
      }),
    ).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
    expect(db.creatorEvent.findFirst).toHaveBeenCalledWith({
      where: { id: "ev_other", creatorId: "BRAND_A" },
    });
    await expect(
      run({ type: "delete_event", event: { id: "ev_other", title: "x" } }),
    ).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
    expect(db.creatorEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: "ev_other", creatorId: "BRAND_A" },
    });
  });
});

describe("for several brands at once", () => {
  const brands = ["BRAND_A", "BRAND_B", "BRAND_C"].map((creatorId) => ({
    creatorId,
    platformId: "clintoncounty",
    name: creatorId,
  }));
  const many = (action: Parameters<Exec>[2], edits?: Parameters<Exec>[3]) =>
    executeForBrands(db as never, brands, action, edits);
  const pins = { type: "create_pins" as const, items: [place("a")], defaults };

  it("makes one copy per brand and keeps every pin job", async () => {
    const r = await many(pins);
    expect(db.locationGroupJob.create.mock.calls.map(([q]) => q.data.creatorId)).toEqual([
      "BRAND_A",
      "BRAND_B",
      "BRAND_C",
    ]);
    expect(r.pinJobIds).toHaveLength(3);
    expect(r.made).toHaveLength(3);
    expect(r.message).toContain("each of 3 brands");
  });

  it("refuses to change what exists, and a shape of one brand, before making anything", async () => {
    await expect(many({ type: "hide_pins", pins: [{ id: "p1", title: "x" }] })).rejects.toThrow(
      /one brand only/,
    );
    await expect(many(pins, { defaults: { look: { shape: "shape_own" } } })).rejects.toThrow(
      /belongs to one brand/,
    );
    expect(db.locationGroup.updateMany).not.toHaveBeenCalled();
    expect(db.locationGroupJob.create).not.toHaveBeenCalled();
  });

  it("stops when the first one is refused, so the card can be fixed", async () => {
    await expect(many(pins, { keep: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("says which brand it didn't work for, and still makes the rest", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.locationGroupJob.create
      .mockResolvedValueOnce({ id: "1" })
      .mockRejectedValueOnce(new Error("db"))
      .mockResolvedValueOnce({ id: "3" });
    const r = await many(pins);
    expect(r.pinJobIds).toEqual(["1", "3"]);
    expect(r.message).toContain("2 of 3 brands; it didn't work for BRAND_B");
    quiet.mockRestore();
  });
});
