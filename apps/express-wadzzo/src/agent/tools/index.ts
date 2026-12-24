// src/agent/tools/index.ts — every tool the map agent can call.
import { analyticsTools } from "./analytics";
import { brandTools } from "./brand";
import type { AgentTool } from "./define";
import { engineTools } from "./engine";
import { proposeTools } from "./propose";
import { searchTools } from "./search";
import { uiTools } from "./ui";

export const AGENT_TOOLS: AgentTool[] = [
  ...searchTools,
  ...brandTools,
  ...analyticsTools,
  ...uiTools,
  ...proposeTools,
];

/**
 * The tools one run is offered: the brand's portal functions when allowed (the brand, or an
 * admin acting for it). An admin is never sent to a portal page: those pages are the admin's own.
 */
export const agentTools = (engine: boolean, { admin = false } = {}): AgentTool[] =>
  (engine ? [...AGENT_TOOLS, ...engineTools] : AGENT_TOOLS).filter(
    (t) => !(admin && t.name === "open_page"),
  );
