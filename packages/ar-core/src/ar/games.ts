/**
 * ── Collect games ──────────────────────────────────────────────────────────
 *
 * How a fan collects a pin in the camera view when the brand added a game to it (docs/collect-games);
 * without one a tap on Collect takes it. This is only the list and the rule for picking one; the games themselves are in
 * `@wadzzo/pin-games`.
 *
 * To add a game: add it here and to `@wadzzo/pin-games`. No database change is needed, and the
 * phone app gets it without a new release (it opens the game from the AR site).
 */
export const PIN_GAMES = [
  {
    id: "sling",
    kind: "skill",
    name: "Net launcher",
    verb: "Launch a net",
    how: "Drag down to pull back, sideways to aim. Let go to fire.",
  },
  {
    id: "plinko",
    kind: "skill",
    name: "Peg drop",
    verb: "Drop it",
    how: "Drag along the top to aim, let go to drop. Land in a WIN cup.",
  },
  {
    id: "safe",
    kind: "puzzle",
    name: "Safe cracker",
    verb: "Crack the safe",
    how: "Turn the dial the way shown. When the line jumps, hold still.",
  },
  {
    id: "crane",
    kind: "skill",
    name: "Vault crane",
    verb: "Use the crane",
    how: "Drag to move the claw. Let go when the light turns gold.",
  },
  {
    id: "ice",
    kind: "tap",
    name: "Ice breaker",
    verb: "Break the ice",
    how: "Tap the glowing crack until the ice bursts.",
  },
  {
    id: "mint",
    kind: "tap",
    name: "The mint",
    verb: "Strike it",
    how: "Tap when the ring of light meets the gold line. Three times.",
  },
  {
    id: "domes",
    kind: "puzzle",
    name: "Three domes",
    verb: "Find the pin",
    how: "Watch which dome hides the pin. Follow it, then tap it.",
  },
  {
    id: "tower",
    kind: "tap",
    name: "Tower",
    verb: "Build the tower",
    how: "Tap to drop each slab on the one below. Build up to the pin.",
  },
  {
    id: "dig",
    kind: "skill",
    name: "Excavation",
    verb: "Dig it out",
    how: "Rub the earth away until the pin is free.",
  },
  {
    id: "rings",
    kind: "puzzle",
    name: "Cipher rings",
    verb: "Turn the rings",
    how: "Turn the rings until every gold bar points up. Start outside.",
  },
  {
    id: "wheel",
    kind: "tap",
    name: "Peg wheel",
    verb: "Fire the pegs",
    how: "Tap to fire a peg into the wheel. Don't hit another peg.",
  },
  {
    id: "lander",
    kind: "skill",
    name: "Soft landing",
    verb: "Land it",
    how: "Hold to fire the rockets, on the side you want to go. Land gently.",
  },
  {
    id: "tones",
    kind: "puzzle",
    name: "Tone lock",
    verb: "Play the lock",
    how: "Watch the pads light up, then play them back. Three rounds.",
  },
  {
    id: "maze",
    kind: "skill",
    name: "Labyrinth",
    verb: "Roll it home",
    how: "Drag to tilt the board. Roll into the green cup, past the holes.",
  },
  {
    id: "slide",
    kind: "skill",
    name: "Long slide",
    verb: "Slide it",
    how: "Flick the pin up the lane. It has to stop in the circle.",
  },
  {
    id: "mosaic",
    kind: "puzzle",
    name: "Mosaic",
    verb: "Fix the picture",
    how: "Tap a tile next to the gap to slide it. Put the picture back.",
  },
  {
    id: "mirrors",
    kind: "puzzle",
    name: "Light path",
    verb: "Guide the light",
    how: "Tap the mirrors to turn them until the light reaches the pin.",
  },
  {
    id: "foundry",
    kind: "skill",
    name: "Foundry",
    verb: "Pour the gold",
    how: "Drag down to pour. Let go between the green marks.",
  },
  {
    id: "peel",
    kind: "skill",
    name: "Unseal",
    verb: "Peel it open",
    how: "Take the loose corner and peel it back. Not too fast.",
  },
  {
    id: "balance",
    kind: "puzzle",
    name: "Assay scale",
    verb: "Weigh it",
    how: "Tap weights on and off until both sides weigh the same.",
  },
  {
    id: "gears",
    kind: "puzzle",
    name: "Gear train",
    verb: "Fix the gears",
    how: "Drag the right gears onto the two empty pins.",
  },
  {
    id: "patch",
    kind: "puzzle",
    name: "Patch panel",
    verb: "Wire it up",
    how: "Drag each cable to a socket. Number plus dots must make five.",
  },
  {
    id: "float",
    kind: "skill",
    name: "Float tank",
    verb: "Float it",
    how: "Hold to fill, let go to drain. Keep the pin in the gold band.",
  },
  {
    id: "winch",
    kind: "skill",
    name: "Deep winch",
    verb: "Haul it up",
    how: "Circle the wheel clockwise to haul the pin up. Not too fast.",
  },
  {
    id: "polish",
    kind: "skill",
    name: "Polishing wheel",
    verb: "Polish it",
    how: "Drag the pin up to the wheel. Back off before it overheats.",
  },
  {
    id: "pressure",
    kind: "tap",
    name: "Pressure lock",
    verb: "Pump it up",
    how: "Tap to pump. Keep the needle in the green to open the locks.",
  },
  {
    id: "lockpick",
    kind: "puzzle",
    name: "Lock pick",
    verb: "Pick the lock",
    how: "Find the bolt that shakes. Lift it to the gold line and let go.",
  },
  {
    id: "tuner",
    kind: "puzzle",
    name: "Signal tuner",
    verb: "Tune in",
    how: "Slide the three faders until your wave covers the gold one.",
  },
  {
    id: "belt",
    kind: "tap",
    name: "Spot the genuine",
    verb: "Find the real one",
    how: "Copies ride the belt. Tap three that match the sample.",
  },
  {
    id: "restore",
    kind: "puzzle",
    name: "Restoration",
    verb: "Repair it",
    how: "The pin is broken. Drag each piece to its place in the ring.",
  },
] as const;

export type PinGameId = (typeof PIN_GAMES)[number]["id"];
export const PIN_GAME_IDS = PIN_GAMES.map((g) => g.id);

/** "Surprise me": each pin gets one of the games. */
export const SURPRISE_GAME = "surprise";

/** What `LocationGroup.collectGame` / `Hotspot.collectGame` may hold; null = no game, a tap on Collect. */
export type CollectGameChoice = PinGameId | typeof SURPRISE_GAME;

/** The game a pin is collected with, as fan clients get it: `verb` is the button's text. */
export interface ArPinGame {
  id: string;
  name: string;
  verb: string;
}

export const isPinGame = (id: unknown): id is PinGameId =>
  (PIN_GAME_IDS as readonly unknown[]).includes(id);

export const pinGame = (id: PinGameId) => PIN_GAMES.find((g) => g.id === id)!;

/** What a stored choice is called in the portal. */
export function collectGameLabel(choice: string | null | undefined) {
  if (choice === SURPRISE_GAME) return "Surprise me";
  return isPinGame(choice) ? pinGame(choice).name : "Tap to collect";
}

/**
 * The game for one pin, or null when it has none. "Surprise me" goes by the pin's id, so a pin has the same game every time
 * it is loaded. A game that no longer exists counts as none.
 */
export function resolvePinGame(choice: string | null | undefined, pinId: string): ArPinGame | null {
  let id = isPinGame(choice) ? choice : null;
  if (choice === SURPRISE_GAME) {
    let h = 2166136261;
    for (let i = 0; i < pinId.length; i++) h = Math.imul(h ^ pinId.charCodeAt(i), 16777619) >>> 0;
    id = PIN_GAME_IDS[h % PIN_GAME_IDS.length]!;
  }
  if (!id) return null;
  const { name, verb } = pinGame(id);
  return { id, name, verb };
}
