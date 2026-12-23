import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn() }));

import { Run } from "../run";
import { uiTools } from "./ui";

const tool = (name: string) => uiTools.find((t) => t.name === name)!;
const newRun = () => new Run("job1", { creatorId: "b1", platformId: "wadzzo" } as never, "conv1");

describe("asking the person to tap the map", () => {
  it("adds one map question and ends the turn", async () => {
    const run = newRun();
    await tool("ask_map_tap").run({ question: "Tap where the first spot is", max: 3 }, run);
    expect(run.blocks).toHaveLength(1);
    expect(run.blocks[0]).toMatchObject({
      kind: "pick_on_map",
      question: "Tap where the first spot is",
      max: 3,
    });
    expect(run.asked).toBe(true);
  });

  it("joins a hunt's taps into a trail on the map", async () => {
    const run = newRun();
    await tool("ask_map_tap").run(
      tool("ask_map_tap").schema.parse({
        question: "Tap the start, then each spot",
        max: 4,
        trail: true,
      }),
      run,
    );
    expect(run.blocks[0]).toMatchObject({ kind: "pick_on_map", trail: true });
  });

  it("keeps the number of taps between 1 and 25", () => {
    const schema = tool("ask_map_tap").schema;
    expect(schema.parse({ question: "q", max: 99 })).toMatchObject({ max: 25 });
    expect(schema.parse({ question: "q", max: 0 })).toMatchObject({ max: 1 });
    expect(schema.parse({ question: "q" })).toMatchObject({ max: 1 });
  });
});

describe("sending the person to a portal page", () => {
  it("only to the portal's own pages", async () => {
    await expect(
      tool("open_page").run({ label: "Go", href: "https://x" }, newRun()),
    ).rejects.toThrow("Only portal pages");
    await expect(tool("open_page").run({ label: "Go", href: "//x.com" }, newRun())).rejects.toThrow(
      "Only portal pages",
    );
  });

  it("adds a button card", async () => {
    const run = newRun();
    await tool("open_page").run(
      { label: "Open the store", href: "/stores", note: "Prices are there" },
      run,
    );
    expect(run.blocks[0]).toMatchObject({
      kind: "open_page",
      label: "Open the store",
      href: "/stores",
      note: "Prices are there",
    });
    expect(run.asked).toBe(false);
  });

  it("never beside a question still waiting for its answer", async () => {
    const run = newRun();
    await tool("ask_map_tap").run({ question: "Tap the start", max: 3 }, run);
    await expect(
      tool("open_page").run({ label: "Open the hunt maker", href: "/pins?hunt=new" }, run),
    ).rejects.toThrow("Wait for the answer");
    expect(run.blocks.map((b) => b.kind)).toEqual(["pick_on_map"]);
  });

  it("is taken back when a question comes after it", async () => {
    const run = newRun();
    await tool("open_page").run({ label: "Open the hunt maker", href: "/pins?hunt=new" }, run);
    await tool("ask_map_tap").run({ question: "Tap the start", max: 3 }, run);
    expect(run.blocks.map((b) => b.kind)).toEqual(["pick_on_map"]);
  });
});
