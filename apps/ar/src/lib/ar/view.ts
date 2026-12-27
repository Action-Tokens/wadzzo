import type { ArView } from "@wadzzo/pin-games";

/**
 * How the phone is held right now, as the AR scene knows it. The scene fills it in while it is on
 * screen and a collect game reads it every frame, so the game stands still in the world exactly as
 * the pins do. Null without motion data.
 */
export const arView: { read: () => ArView | null } = { read: () => null };
