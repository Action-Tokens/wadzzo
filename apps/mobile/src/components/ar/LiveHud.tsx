import { create } from "zustand";

import { CompassStrip, EdgeArrows, Radar } from "~/components/ar/ArHud";
import type { PlacedPin } from "~/components/ar/ArWorld";
import type { useColors } from "~/theme/theme";
import { relativeYaw, yawFromForward, type Calibration } from "~/lib/viro/placement";

/** `up` is only there while a collect game is on (then it is every frame, and the HUD is away). */
export type Pose = { position: number[]; forward: number[]; up?: number[] };

/**
 * Where the camera is, about 10 times a second. Only the parts that move with the camera (radar,
 * edge arrows, compass) read it: when the whole AR screen re-rendered on every update, the work
 * piled up on a warm phone until taps stopped getting through.
 */
export const useArPose = create<{ pose: Pose | null }>(() => ({ pose: null }));

/** More than a held hand's tremble: about 0.5° or 3 cm. */
export const poseMoved = (from: Pose | null, to: Pose) =>
  !from ||
  to.forward.some((v, i) => Math.abs(v - from.forward[i]!) > 0.008) ||
  to.position.some((v, i) => Math.abs(v - from.position[i]!) > 0.03);

type Rarity = ReturnType<typeof useColors>["rarity"];

function useHudItems(placed: PlacedPin[], focusedId: string | null, rc: Rarity) {
  const pose = useArPose((s) => s.pose);
  if (!pose) return [];
  return placed
    .filter((p) => !p.hidden)
    .map((p) => ({
      id: p.pin.id,
      yaw: relativeYaw(pose.position, pose.forward, p.position),
      distance: p.distance,
      capturable: p.capturable,
      focused: p.pin.id === focusedId,
      color: rc(p.pin.rarity),
    }));
}

export function LiveRadar({ placed, focusedId, rc }: { placed: PlacedPin[]; focusedId: string | null; rc: Rarity }) {
  return <Radar items={useHudItems(placed, focusedId, rc)} />;
}

export function LiveEdgeArrows({ placed, focusedId, rc }: { placed: PlacedPin[]; focusedId: string | null; rc: Rarity }) {
  const items = useHudItems(placed, focusedId, rc);
  return <EdgeArrows items={items.filter((i) => i.id !== focusedId)} />;
}

export function LiveCompass({ cal, heading, top }: { cal: Calibration | null; heading: number | null; top: number }) {
  const pose = useArPose((s) => s.pose);
  const camYaw = pose ? yawFromForward(pose.forward) : null;
  return <CompassStrip heading={cal && camYaw != null ? (camYaw + cal.sceneNorthOffset) % 360 : heading} top={top} />;
}
