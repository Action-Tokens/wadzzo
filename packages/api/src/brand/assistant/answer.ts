import type { AgentBlock } from "@wadzzo/agent-contract";

/** "lat,lng" → a point, or null when it isn't one. */
function point(label: string): { lat: number; lng: number } | null {
  const [lat, lng] = label.split(",").map((n) => Number(n.trim()));
  if (lat === undefined || lng === undefined || !Number.isFinite(lat) || !Number.isFinite(lng))
    return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/**
 * A question card with the person's answer on it (`labels`: the options they tapped, or for a
 * map card the points as "lat,lng"), so it shows answered after a reload. Other cards unchanged.
 */
export function answerBlock(block: AgentBlock, labels: string[]): AgentBlock {
  if (block.kind === "choices") return { ...block, answered: labels };
  if (block.kind === "pick_on_map") {
    const points = labels.map(point).filter((p) => p !== null);
    return { ...block, answered: points.slice(0, block.max) };
  }
  return block;
}
