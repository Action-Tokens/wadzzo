import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn() }));
vi.mock("./scope", async (actual) => ({
  ...(await actual<typeof import("./scope")>()),
  pinLookFor: async () => null,
  ownPins: async (_: string, ids: string[]) => ids.map((id) => ({ id, title: id })),
  findHotspots: async () => [{ id: "h1", title: "Coffee" }],
}));

import { Run } from "../run";
import { proposeTools } from "./propose";

/** The brand usually makes auto-collect pins. */
const brand = {
  creatorId: "b1",
  platformId: "wadzzo",
  habits: { type: "LANDMARK", durationDays: 30, autoCollect: true, pinNumber: 1 },
};
async function propose(name: string, input: object) {
  const run = new Run("job1", brand as never, "conv1");
  const ref = run.addResult({
    kind: "places",
    id: "s1",
    title: "Parks",
    items: [{ key: "a", title: "Eagle Point", lat: 1, lng: 2, kind: "place" }],
  } as never);
  const tool = proposeTools.find((t) => t.name === name)!;
  await tool.run(tool.schema.parse({ ...(name === "propose_pins" && { ref }), ...input }), run);
  return run.actions[0]!;
}

describe("collect games in the chat (docs/collect-games)", () => {
  it("new pins get the game, and are not auto-collected even if the brand's usually are", async () => {
    const { action } = await propose("propose_pins", { game: "safe" });
    expect(action).toMatchObject({ defaults: { collectGame: "safe", autoCollect: false } });
  });

  it("no game asked for: nothing about games, and the brand's usual settings", async () => {
    const { action } = await propose("propose_pins", {});
    if (action.type !== "create_pins") throw new Error("not pins");
    expect(action.defaults).not.toHaveProperty("collectGame");
    expect(action.defaults.autoCollect).toBe(true);
  });

  it("a game with auto-collect is refused, and so is a game that doesn't exist", async () => {
    await expect(propose("propose_pins", { game: "safe", autoCollect: true })).rejects.toThrow(
      /can't have a game/,
    );
    await expect(propose("propose_pins", { game: "chess" })).rejects.toThrow();
  });

  it("adds a game to pins there already are, or takes it away", async () => {
    const pins = { mode: "update", pinIds: ["p1"] };
    expect(
      (await propose("propose_pin_changes", { ...pins, changes: { game: "surprise" } })).action,
    ).toMatchObject({ changes: { collectGame: "surprise", autoCollect: false } });
    const off = (await propose("propose_pin_changes", { ...pins, changes: { game: "none" } }))
      .action;
    if (off.type !== "update_pins") throw new Error("not a change");
    expect(off.changes).toEqual({ collectGame: null });
  });

  it("hotspots: new and changed", async () => {
    const made = await propose("propose_hotspot", {
      mode: "create",
      title: "Coffee",
      lat: 1,
      lng: 2,
      game: "plinko",
    });
    expect(made.action).toMatchObject({ hotspot: { collectGame: "plinko", autoCollect: false } });
    const changed = await propose("propose_hotspot", {
      mode: "update",
      hotspotId: "h1",
      game: "none",
    });
    expect(changed.action).toMatchObject({ changes: { collectGame: null } });
  });
});
