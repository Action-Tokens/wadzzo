import type * as THREE from "three";

import type { Loop, Sound } from "./sound";
import type { Point, Stage } from "./stage";

/** What a game gets to build and run itself with. */
export interface GameContext extends Pick<
  Stage,
  "scene" | "camera" | "particles" | "frame" | "hit" | "project"
> {
  /** The pin, as a medal about 2 units wide. Not in the scene yet: the game places it. */
  medal: THREE.Group;
  /** The pin's picture, square, for a game that shows it another way. */
  face: THREE.Texture;
  sound: Sound;
  /** The live camera is behind the game: leave out floors, walls and other scenery. */
  seeThrough: boolean;
  /** A sound that keeps going; stopped by itself when the game closes. */
  loop: (o: Parameters<Sound["loop"]>[0]) => Loop;
  /** Vibrates (milliseconds, or on/off/on… steps). */
  buzz: (pattern: number | number[]) => void;
  /** One short line under the game. */
  say: (text: string) => void;
  progress: (done: number, of: number) => void;
  /** Runs `fn(0…1)` over `seconds`, then `then`. */
  tween: (seconds: number, fn: (t: number) => void, then?: () => void) => void;
  after: (seconds: number, then: () => void) => void;
  shake: (amount: number) => void;
  /** A failed try. After a few the fan is offered the easier game. */
  miss: () => void;
  /** The pin is won. */
  win: () => void;
}

/** A running game. Points are CSS pixels on the canvas. */
export interface RunningGame {
  down?: (p: Point) => void;
  move?: (p: Point) => void;
  up?: () => void;
  update?: (dt: number, time: number) => void;
  /** What the automated checks read to play it (see docs/collect-games). */
  state: object;
}

export type Game = (ctx: GameContext) => RunningGame;
