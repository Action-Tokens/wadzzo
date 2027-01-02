import { create } from "zustand";

import type { Pose } from "./aim";
import { groundHeight, type Surface } from "./ground";
import { type DigStage, GROUND_DEG, groundAhead, type Seek, seek, startSeek } from "./seek";
import type { SpadeHand } from "./spade";

/**
 * ── Digging up a hunt's piece (docs/hunts) ─────────────────────────────────
 *
 * The web's flow, on the real ground: the area is marked where the spot is, the fan turns to it, then
 * points the phone at the ground, and the shovel goes in right there. The phone follows its own
 * movement, so unlike on the web the shovel then stays where it is and one can walk round it.
 */

/** The strokes each spot has had on this visit to the camera, by pin. */
export const useStrokes = create<{ strokes: Record<string, number>; stroke: (pinId: string) => void }>((set) => ({
  strokes: {},
  stroke: (pinId) => set((s) => ({ strokes: { ...s.strokes, [pinId]: (s.strokes[pinId] ?? 0) + 1 } })),
}));

type V3 = [number, number, number];
export type Site = {
  /** The pin being looked for or dug up. */
  pinId: string | null;
  stage: DigStage;
  /** Looking at the ground, but the phone hasn't found it yet. */
  searching: boolean;
  /** Where the shovel goes in, on the ground; where the fan looks until it is in. */
  place: V3 | null;
  /** Degrees about the upright, so its front is to the fan. */
  turn: number;
  /** How high the ground is in the scene. Null until the phone has found it. */
  ground: number | null;
};
const NOWHERE: Site = { pinId: null, stage: "find", searching: false, place: null, turn: 0, ground: null };
export const useSite = create<Site>(() => NOWHERE);

/** The thumb on the screen, read as it moves. */
export const thumb: { hand: SpadeHand | null } = { hand: null };

/** A phone is held about this high, metres: where the ground is taken to be while it isn't found. */
const EYE_M = 1.45;
/** Looked at the ground this long without the phone finding it (dark, or bare floor): go on anyway. */
const GIVE_UP_S = 5;
/** Walked this far from the shovel: the area is marked again. */
const LEFT_M = 12;

const surfaces = new Map<string, Surface>();
let way: Seek = startSeek();
let last = 0;
let looked = 0;
let shown = 0;

export function resetDigging() {
  surfaces.clear();
  way = startSeek();
  last = looked = shown = 0;
  thumb.hand = null;
  useSite.setState(NOWHERE);
  useStrokes.setState({ strokes: {} });
}

export const surfaceFound = (s: Surface) => {
  if (s.type === undefined || s.type === "plane") surfaces.set(s.anchorId, s);
};
export const surfaceGone = (s: { anchorId: string }) => void surfaces.delete(s.anchorId);

/** One camera frame. `target` is the spot in range to dig at, if any. */
export function followSite(pose: Pose, target: { id: string; position: readonly number[] } | null, now: number) {
  const was = useSite.getState();
  const [x = 0, y = 0, z = 0] = pose.position;
  if (target?.id !== (was.pinId ?? undefined)) {
    way = startSeek();
    looked = 0;
    thumb.hand = null;
    useSite.setState({ ...NOWHERE, ground: was.ground, pinId: target?.id ?? null });
    last = now;
    return;
  }
  if (!target) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (was.stage === "dig" && was.place) {
    if (Math.hypot(was.place[0] - x, was.place[2] - z) < LEFT_M) return;
    way = startSeek();
    looked = 0;
    useSite.setState({ stage: "find", place: null, searching: false });
    return;
  }

  const [fx = 0, fy = 0, fz = -1] = pose.forward;
  const down = (Math.asin(Math.max(-1, Math.min(1, fy / (Math.hypot(fx, fy, fz) || 1)))) * -180) / Math.PI;
  const [dx, dz] = [(target.position[0] ?? 0) - x, (target.position[2] ?? 0) - z];
  const aside = (((Math.atan2(dx, -dz) - Math.atan2(fx, -fz)) * 180) / Math.PI + 540) % 360 - 180;
  const found = groundHeight(surfaces.values(), y);
  const looking = way.stage === "ground" && down >= GROUND_DEG;
  looked = looking ? looked + dt : 0;
  const ready = found !== null || looked >= GIVE_UP_S;
  way = seek(way, { aside, distance: Math.hypot(dx, dz), down: ready ? down : Math.min(down, 0) }, dt);

  if (way.stage === "find") {
    if (was.stage !== "find" || was.ground !== found) useSite.setState({ stage: "find", place: null, searching: false, ground: found });
    return;
  }
  // The ring goes where they look, ten times a second; the shovel once, exactly.
  if (way.stage === was.stage && now - shown < 100) return;
  shown = now;
  const ground = found ?? y - EYE_M;
  const flat = Math.hypot(fx, fz) || 1;
  const ahead = groundAhead(y - ground, down);
  useSite.setState({
    stage: way.stage,
    searching: looking && !ready,
    ground: found,
    place: [x + (fx / flat) * ahead, ground, z + (fz / flat) * ahead],
    turn: (Math.atan2(-fx, -fz) * 180) / Math.PI,
  });
}
