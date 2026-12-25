import type { HuntBend, HuntDrawing, LatLng } from "./paper";

/**
 * A treasure hunt as `/api/mobile/v1/hunts…` sends it (docs/02-api.md, Hunts; the server builds it
 * in packages/api/src/ar/routers/hunts.ts): its paper map, its spots and the viewer's progress.
 */
export interface FanHunt {
  id: string;
  title: string;
  description: string | null;
  /** The picture the puzzle is cut from. */
  coverImage: string | null;
  /** The paper map's picture. */
  mapImage: string | null;
  /** What that picture was drawn from, to draw progress on top of it (`paperLayout`). */
  map: { title: string; start: LatLng; bends: HuntBend[]; drawings: HuntDrawing[] } | null;
  /** In order, or any order: each spot's `lockReason` already follows it. */
  order: "ORDERED" | "ANY";
  /** The way, one line per spot, as [lng, lat] points. */
  path: [number, number][][];
  distanceMetres: number;
  estMinutes: number;
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  startDate: string;
  endDate: string;
  /** Over: fans who joined keep their pieces, and nothing more can be collected. */
  ended: boolean;
  brand: { id: string; name: string; imageUrl: string | null };
  runners: number;
  spots: FanHuntSpot[];
  progress: { done: number; total: number; next: number | null; complete: boolean };
  /** Mine: null until I start it (or collect its first spot). */
  run: { startedAt: string; completedAt: string | null } | null;
  reward: HuntReward | null;
}

export interface FanHuntSpot {
  /** 1-based. Spot n gives piece n - 1 of the puzzle. */
  position: number;
  clue: string;
  title: string;
  imageUrl: string | null;
  /** The pin id for `/pins/:id` and collect. */
  pinId: string | null;
  lat: number;
  lng: number;
  done: boolean;
  /** Taken down or out of time: it can't be collected any more. */
  unavailable: boolean;
  /** Why it can't be collected yet (the hunt's order), or null. */
  lockReason: string | null;
}

export interface HuntReward {
  name: string;
  code: string;
  thumbnail: string | null;
  remaining: number;
  limit: number;
  claimed: boolean;
  /** Once claimed: the reward's pin, in my collection. */
  pinId: string | null;
}
