import { describe, expect, it } from "vitest";

import type { AgentBlock } from "@wadzzo/agent-contract";

import { answerBlock } from "../answer";

describe("marking a question answered", () => {
  it("keeps the options tapped on a choices card", () => {
    const b = {
      kind: "choices",
      id: "c",
      question: "q",
      options: [],
      multiple: false,
      allowOther: true,
    } as AgentBlock;
    expect(answerBlock(b, ["Parks"])).toEqual({ ...b, answered: ["Parks"] });
  });

  it("keeps the points tapped on a map card, as numbers", () => {
    const b = { kind: "pick_on_map", id: "m", question: "q", max: 2 } as AgentBlock;
    expect(answerBlock(b, ["44.69,-73.45", "44.7,-73.5"])).toEqual({
      ...b,
      answered: [
        { lat: 44.69, lng: -73.45 },
        { lat: 44.7, lng: -73.5 },
      ],
    });
  });

  it("drops taps that aren't points, or more than asked for", () => {
    const b = { kind: "pick_on_map", id: "m", question: "q", max: 1 } as AgentBlock;
    expect(answerBlock(b, ["x,y", "91,0", "1,2", "3,4"])).toEqual({
      ...b,
      answered: [{ lat: 1, lng: 2 }],
    });
  });

  it("leaves other cards alone", () => {
    const b = { kind: "open_page", id: "o", label: "Go", href: "/x" } as AgentBlock;
    expect(answerBlock(b, ["a"])).toBe(b);
  });
});
