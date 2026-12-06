// What the editor's Ask AI sees of a map_style job, read by polling (maps.custom.aiPoll) and by the
// event stream (GET /api/map-ai/:jobId/events) alike.

import type { AgentStep, MapStyleResult } from "@wadzzo/agent-contract";

import type { PollResult } from "./jobs";

export type MapAiState = {
  status: PollResult["status"];
  steps: AgentStep[];
  /** The finished run's result. */
  result: MapStyleResult | null;
  /** While a run made part by part is going: the parts done so far (`soFar` says how many). */
  partial: MapStyleResult | null;
  error?: string;
};

/** Only the person who asked may see a run (platform maps have no brand). */
export const isOwnMapStyleJob = (job: PollResult, userId: string) =>
  job.type === "map_style" && job.creatorId === userId;

export const isFinished = (status: PollResult["status"]) =>
  status === "completed" || status === "failed" || status === "cancelled";

export function mapAiState(job: PollResult): MapAiState {
  const result = (job.result ?? null) as MapStyleResult | null;
  return {
    status: job.status,
    steps: (job.steps ?? []) as AgentStep[],
    result: job.status === "completed" ? result : null,
    partial: job.status === "processing" && result?.soFar ? result : null,
    ...(job.status === "failed"
      ? { error: "The AI couldn't finish that. Try again in a moment." }
      : {}),
  };
}
