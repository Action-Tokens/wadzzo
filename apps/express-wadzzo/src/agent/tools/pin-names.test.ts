import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn() }));
vi.mock("./scope", async (actual) => ({
  ...(await actual<typeof import("./scope")>()),
  pinLookFor: async () => null,
}));

import { Run } from "../run";
import { proposeTools } from "./propose";

const tool = proposeTools.find((t) => t.name === "propose_pins")!;
const place = (key: string, title: string) => ({
  key,
  title,
  lat: 23.8,
  lng: 90.4,
  kind: "place" as const,
});

describe("pins named by the person", () => {
  const setUp = () => {
    const run = new Run("job1", { creatorId: "b1", platformId: "wadzzo" } as never, "conv1");
    const ref = run.addResult({
      kind: "places",
      id: "s1",
      title: "Theatres",
      items: [place("a", "Novo Theatre, Dhaka"), place("b", "Star Cineplex")],
    } as never);
    return { run, ref };
  };

  it("keeps the name the person asked for, on that place only", async () => {
    const { run, ref } = setUp();
    await tool.run(tool.schema.parse({ ref, names: { a: "Admin test pin" } }), run);
    const action = run.actions[0]!.action;
    if (action.type !== "create_pins") throw new Error("not pins");
    expect(action.items.map((i) => i.title)).toEqual(["Admin test pin", "Star Cineplex"]);
  });

  it("uses the place's own name when none is given", async () => {
    const { run, ref } = setUp();
    await tool.run(tool.schema.parse({ ref }), run);
    const action = run.actions[0]!.action;
    if (action.type !== "create_pins") throw new Error("not pins");
    expect(action.items[0]!.title).toBe("Novo Theatre, Dhaka");
  });
});
