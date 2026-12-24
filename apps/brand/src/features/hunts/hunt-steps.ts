import type { Step } from "~/ui/steps";

import type { HuntDraft } from "./maker-store";
import type { RewardChoice } from "./reward-item";

/** The hunt panel's steps (docs/superpowers/specs/2026-12-23-step-panels-design.md). */
export const HUNT_STEPS: Step[] = [
  { id: "map", label: "Map" },
  { id: "details", label: "Details" },
  { id: "spots", label: "Spots" },
  { id: "reward", label: "Reward" },
];

/** What still stops Next on `step`; empty when the step is done. */
export function huntStepProblems(
  draft: HuntDraft,
  step: string,
  rewardChoice: RewardChoice,
): string[] {
  const problems: string[] = [];
  if (step === "map") {
    if (!draft.start) problems.push("Place the start on the map");
    if (draft.spots.length < 2) problems.push("Add at least 2 spots");
  } else if (step === "details") {
    if (!draft.title.trim()) problems.push("Add a title");
    if (draft.endDate <= draft.startDate) problems.push("The end must be after the start");
  } else if (step === "reward" && !draft.reward) {
    if (rewardChoice === "store") problems.push("Pick an item");
    if (rewardChoice === "upload") problems.push("Create the item first");
  }
  return problems;
}
