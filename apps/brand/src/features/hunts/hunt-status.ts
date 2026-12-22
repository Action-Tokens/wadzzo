import type { HuntStatus } from "@wadzzo/schemas/hunt";
import type { Tone } from "@wadzzo/ui/patterns/status-pill";

export const STATUS_TONE: Record<HuntStatus, Tone> = {
  DRAFT: "neutral",
  PENDING: "warning",
  LIVE: "success",
  ENDED: "neutral",
};
