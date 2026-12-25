/**
 * Aiming at a pin in AR: which pin the camera points at, and when its card opens and closes.
 *
 * Run on every camera frame (not on the screen's 10-a-second pose updates), so a hand's shake
 * near a pin's edge doesn't restart the wait. A pin being aimed at gets a wider cone than the
 * others (so it doesn't flicker in and out), a short miss doesn't restart the wait, and the open
 * card stays while you aim anywhere near its pin.
 */

/** Aim this long at a pin to open its card. */
export const FOCUS_OPEN_MS = 250;
/** Look away this long to close it. */
export const FOCUS_CLOSE_MS = 450;
/** A miss shorter than this doesn't restart the wait to open. */
export const AIM_GAP_MS = 200;
/** A tapped pin stays open this long even when you aren't aiming at it. */
export const TAP_HOLD_MS = 2_000;
/** Smallest cone (degrees, half-angle) round a pin, however far away. */
export const MIN_CONE_DEG = 8;
/** How much wider the cone is for the pin already open or being aimed at. */
export const STICKY_OPEN = 1.6;
export const STICKY_CANDIDATE = 1.3;

export type AimTarget = { id: string; position: readonly number[]; radius: number };
export type Pose = { position: readonly number[]; forward: readonly number[] };

export type AimState = {
  /** The pin whose card is open. */
  focused: string | null;
  /** Until when the open card stays without being aimed at (last aimed at, or a tap's hold). */
  keepUntil: number;
  /** The pin being aimed at, waiting to open, since when, and when last seen. */
  candidate: string | null;
  since: number;
  seen: number;
};

export const initialAim = (): AimState => ({ focused: null, keepUntil: 0, candidate: null, since: 0, seen: 0 });

function angleTo(pose: Pose, point: readonly number[]) {
  const dx = (point[0] ?? 0) - (pose.position[0] ?? 0);
  const dy = (point[1] ?? 0) - (pose.position[1] ?? 0);
  const dz = (point[2] ?? 0) - (pose.position[2] ?? 0);
  const len = Math.hypot(dx, dy, dz) || 1;
  const f = pose.forward;
  const flen = Math.hypot(f[0] ?? 0, f[1] ?? 0, f[2] ?? 0) || 1;
  const dot = (dx * (f[0] ?? 0) + dy * (f[1] ?? 0) + dz * (f[2] ?? 0)) / (len * flen);
  return { angle: (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI, range: Math.hypot(dx, dz) || 1 };
}

/** The pin the camera points at, if any: the closest to the centre, `prefer` winning a tie of cones. */
export function pickAimed(pose: Pose, targets: readonly AimTarget[], state: AimState, prefer?: string | null): string | null {
  let best: { id: string; score: number } | null = null;
  for (const t of targets) {
    const { angle, range } = angleTo(pose, t.position);
    const sticky = t.id === state.focused ? STICKY_OPEN : t.id === state.candidate ? STICKY_CANDIDATE : 1;
    const cone = Math.max(MIN_CONE_DEG, (Math.atan(t.radius / range) * 180) / Math.PI) * sticky;
    if (angle > cone) continue;
    // How far off centre, as a share of its cone: the open pin and a preferred one win close calls.
    const score = angle / cone - (t.id === prefer ? 0.5 : 0);
    if (!best || score < best.score) best = { id: t.id, score };
  }
  return best?.id ?? null;
}

/** One camera frame: the next state, given the pin aimed at now (`pickAimed`). */
export function stepAim(state: AimState, aimed: string | null, now: number): AimState {
  const s = { ...state };
  if (aimed && aimed === s.focused) {
    s.keepUntil = Math.max(s.keepUntil, now + FOCUS_CLOSE_MS);
    s.candidate = null;
  } else if (aimed) {
    if (s.candidate !== aimed || now - s.seen > AIM_GAP_MS) {
      s.candidate = aimed;
      s.since = now;
    }
    s.seen = now;
    if (now - s.since >= FOCUS_OPEN_MS) {
      s.focused = aimed;
      s.keepUntil = now + FOCUS_CLOSE_MS;
      s.candidate = null;
    }
  } else if (s.candidate && now - s.seen > AIM_GAP_MS) {
    s.candidate = null;
  }
  if (s.focused && s.focused !== aimed && now >= s.keepUntil) s.focused = null;
  return s;
}

/** A tap on a pin opens it at once and holds it open a while. */
export function tapAim(state: AimState, id: string, now: number): AimState {
  return { ...state, focused: id, keepUntil: now + TAP_HOLD_MS, candidate: null };
}
