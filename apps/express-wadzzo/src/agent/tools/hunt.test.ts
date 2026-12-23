import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn() }));

import { Run } from "../run";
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

  it("needs a short name, 2 to 25 spots and a clue for each", () => {
    const bad = (over: object) => tool.schema.safeParse({ ...args, ...over }).success;
    expect(bad({ title: "A name far too long for the map" })).toBe(false);
    expect(bad({ spots: args.spots.slice(0, 1) })).toBe(false);
    expect(bad({ spots: [args.spots[0], { ...args.spots[1], clue: " " }] })).toBe(false);
  });
});
