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

/** The tools one run is offered: the brand's portal functions only when the brand itself chats. */
export const agentTools = (engine: boolean): AgentTool[] =>
  engine ? [...AGENT_TOOLS, ...engineTools] : AGENT_TOOLS;
