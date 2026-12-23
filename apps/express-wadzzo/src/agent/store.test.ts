import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ db: {} }));

import { withCardNotes } from "./store";

describe("what the AI remembers of a map-tap card", () => {
  it("keeps the places tapped, so the person's message can stay simple", () => {
    const note = withCardNotes(
      "",
      [
        {
          kind: "pick_on_map",
          id: "m",
          question: "Tap where each spot is",
          max: 2,
          answered: [
            { lat: 44.6994871, lng: -73.4529123 },
            { lat: 44.7, lng: -73.5 },
          ],
        },
      ],
      new Map(),
    );
    expect(note).toContain("44.69949,-73.45291; 44.7,-73.5");
  });
});

describe("notes about cards never reach the person", () => {
  it("drops lines the AI copied from its card notes", async () => {
    const { withoutCardNotes } = await import("./store");
    expect(
      withoutCardNotes(
        'Nearly there.\n[asked: "How often should it drop pins?" options: Every day | Every week → answered: Every day]',
      ),
    ).toBe("Nearly there.");
    expect(withoutCardNotes("[proposed create_hotspot: x → pending]")).toBe("");
    expect(withoutCardNotes("Done.\n[open the hunt maker]")).toBe("Done.");
  });

  it("keeps ordinary text, brackets included", async () => {
    const { withoutCardNotes } = await import("./store");
    expect(withoutCardNotes("Your pins [3 of them] are live.")).toBe(
      "Your pins [3 of them] are live.",
    );
  });
});
