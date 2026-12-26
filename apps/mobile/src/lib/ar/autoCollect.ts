// Copied from apps/ar/src/lib/ar/autoCollect.ts (tested there) — keep in sync.
import { AR_CAPTURE_RADIUS, distanceMeters } from "./geo";
import { pinStatus } from "./rarity";
import type { ArPin } from "./types";

export const AUTO_COLLECT_DELAY_MS = 1_200;

/** The first drop the map may take by itself where the fan stands. Hunt spots are found in the camera, in order (docs/hunts). */
export function autoCollectTarget(
  pins: readonly ArPin[],
  fix: { lat: number; lng: number },
): ArPin | null {
  return (
    pins.find(
      (p) =>
        p.autoCollect &&
        !p.hunt &&
        pinStatus(p) === "collectible" &&
        distanceMeters(fix, p) <= AR_CAPTURE_RADIUS,
    ) ?? null
  );
}

/**
 * Waits `delay` once a drop comes into range, then takes it. The wait is tied to the drop, not to
 * the position: a phone reports where it is about once a second, and restarting the wait on every
 * report meant a walking fan never got their drop. A drop is tried once while the fan stays in its
 * range (a failed claim isn't repeated every second); it is tried again after they leave and come back.
 */
export interface AutoCollectTimer {
  /** The drop in range now, or null. */
  aim(pin: ArPin | null): void;
  stop(): void;
}

export function createAutoCollectTimer(
  fire: (pin: ArPin) => void,
  delay = AUTO_COLLECT_DELAY_MS,
): AutoCollectTimer {
  let aimed: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    aim(pin: ArPin | null) {
      const id = pin?.id ?? null;
      if (id === aimed) return;
      clearTimeout(timer);
      aimed = id;
      if (pin) timer = setTimeout(() => fire(pin), delay);
    },
    stop() {
      clearTimeout(timer);
      aimed = null;
    },
  };
}
