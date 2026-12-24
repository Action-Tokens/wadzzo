import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn() }));
const findHunts = vi.fn();
vi.mock("./scope", async (actual) => ({
  ...(await actual<typeof import("./scope")>()),
  findHunts: (...args: unknown[]) => findHunts(...args) as unknown,
}));

import { autoHuntStart } from "@wadzzo/geo/hunt-geometry";

import { Run } from "../run";
import { brandTools } from "./brand";
import { proposeTools } from "./propose";

const tool = proposeTools.find((t) => t.name === "propose_hunt")!;
const newRun = () => new Run("job1", { creatorId: "b1", platformId: "wadzzo" } as never, "conv1");
const args = {
  title: " Duck hunt ",
  start: { lat: 23.8, lng: 90.4 },
  spots: [
    { lat: 23.81, lng: 90.41, title: "The gate", clue: "Where you came in" },
    { lat: 23.82, lng: 90.42, title: "The pond", clue: "Ducks live here" },
  ],
};

describe("a hunt made in the chat", () => {
  it("becomes one hunt card with its spots and clues, in order, for 30 days", async () => {
    const run = newRun();
    await tool.run(tool.schema.parse(args), run);
    expect(run.actions).toHaveLength(1);
    const action = run.actions[0]!.action;
    expect(action).toMatchObject({
      type: "create_hunt",
      hunt: { title: "Duck hunt", start: args.start, spots: args.spots, order: "ORDERED" },
    });
    if (action.type !== "create_hunt") throw new Error("not a hunt");
    const days = (Date.parse(action.hunt.endDate) - Date.parse(action.hunt.startDate)) / 86_400_000;
    expect(days).toBe(30);
  });

  it("starts a short walk before spot 1 when only the spots were tapped", async () => {
    const run = newRun();
    const { start: _tapped, ...spotsOnly } = args;
    await tool.run(tool.schema.parse(spotsOnly), run);
    const action = run.actions[0]!.action;
    if (action.type !== "create_hunt") throw new Error("not a hunt");
    expect(action.hunt.start).toEqual(autoHuntStart(args.spots));
    expect(action.hunt.spots).toHaveLength(2);
  });

  it("needs a short name, 2 to 25 spots and a clue for each", () => {
    const bad = (over: object) => tool.schema.safeParse({ ...args, ...over }).success;
    expect(bad({ title: "A name far too long for the map" })).toBe(false);
    expect(bad({ spots: args.spots.slice(0, 1) })).toBe(false);
    expect(bad({ spots: [args.spots[0], { ...args.spots[1], clue: " " }] })).toBe(false);
  });
});

describe("changing a hunt from the chat", () => {
  const change = proposeTools.find((t) => t.name === "propose_hunt_change")!;
  const mine = {
    id: "h1",
    title: "Duck hunt",
    status: "PENDING",
    endDate: "2027-01-22",
    spots: [],
  };

  it("becomes one card with the brand's own hunt and only what changes", async () => {
    findHunts.mockResolvedValueOnce([mine]);
    const run = newRun();
    await change.run(
      change.schema.parse({
        huntId: "h1",
        clues: [{ spot: 2, clue: "Swans too" }],
        endDate: "2027-02-01",
      }),
      run,
    );
    expect(findHunts).toHaveBeenCalledWith("b1", expect.objectContaining({ ids: ["h1"] }));
    expect(run.actions[0]!.action).toMatchObject({
      type: "update_hunt",
      hunt: { id: "h1", title: "Duck hunt" },
      changes: { clues: [{ spot: 2, clue: "Swans too" }] },
    });
    // Through that whole day, where the brand is.
    const action = run.actions[0]!.action as { changes: { endDate: string } };
    const end = new Date(action.changes.endDate);
    expect([end.getFullYear(), end.getMonth() + 1, end.getDate(), end.getHours()]).toEqual([
      2027, 2, 1, 23,
    ]);
  });

  it("ends at the end of that day where the brand is, not on the server's clock", async () => {
    findHunts.mockResolvedValueOnce([mine]);
    const run = new Run("job1", { creatorId: "b1", platformId: "wadzzo" } as never, "conv1", {
      engine: true,
      timeZone: "America/New_York",
    });
    await change.run(change.schema.parse({ huntId: "h1", endDate: "2027-02-01" }), run);
    const action = run.actions[0]!.action as { changes: { endDate: string } };
    expect(action.changes.endDate).toBe("2027-02-02T04:59:59.999Z");
  });

  it("refuses a hunt that isn't the brand's, or no change at all", async () => {
    findHunts.mockResolvedValueOnce([]);
    await expect(
      change.run(change.schema.parse({ huntId: "x", title: "Mine now" }), newRun()),
    ).rejects.toThrow("isn't one of this brand's hunts");
    findHunts.mockResolvedValueOnce([mine]);
    await expect(change.run(change.schema.parse({ huntId: "h1" }), newRun())).rejects.toThrow(
      "No changes",
    );
  });
});

describe("finding the brand's hunts", () => {
  const find = brandTools.find((t) => t.name === "find_hunts")!;
  const trail = {
    id: "h9",
    title: "Fyron Trail",
    status: "PENDING",
    endDate: "2027-01-22T00:00:00.000Z",
    spots: [{ spot: 1, title: "Oak", clue: "Old tree" }],
  };

  it("looks at every status when the one asked for has none, and says so", async () => {
    findHunts.mockReset();
    findHunts.mockResolvedValueOnce([]).mockResolvedValueOnce([trail]);
    const out = await find.run({ text: "Fyron Trail", status: "DRAFT", limit: 20 }, newRun());
    expect(findHunts).toHaveBeenLastCalledWith(
      "b1",
      expect.not.objectContaining({ status: "DRAFT" }),
    );
    const text = JSON.stringify(out);
    expect(text).toContain("h9 | Fyron Trail | in review");
    expect(text).toMatch(/no draft hunts/i);
  });
});

describe("what the AI is told with the brand's hunts", () => {
  const find = brandTools.find((t) => t.name === "find_hunts")!;
  const one = { id: "h9", title: "Trail", status: "PENDING", endDate: "2027-01-22", spots: [] };

  it("how to copy, end, send or delete one, when the brand's portal functions are on", async () => {
    findHunts.mockReset().mockResolvedValue([one]);
    const run = new Run("job1", { creatorId: "b1" } as never, "conv1", { engine: true });
    expect(JSON.stringify(await find.run({ limit: 20 }, run))).toMatch(/copy[^"]*find_actions/);
  });

  it("nothing about portal functions when they are off", async () => {
    findHunts.mockReset().mockResolvedValue([one]);
    expect(JSON.stringify(await find.run({ limit: 20 }, newRun()))).not.toMatch(/find_actions/);
  });
});
