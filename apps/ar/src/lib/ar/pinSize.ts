/** How large pins and their cards are, as a multiple of what they first were. */
export const PIN_SCALE = 2;

/** How wide a card is for each metre away, near or far, where there is room over its pin. */
const CARD_WIDTH = 0.32 * PIN_SCALE;
/** Never less than this: smaller can't be read. */
const CARD_LEAST = 0.32;
/** The most of the screen's width a card fills. */
const CARD_FILLS = 0.92;
/** Its foot, in the pin's radii over the pin's middle: just clear of the pin. */
const CARD_CLEARS = 1.08;
/** How far up the screen, from its middle, a card reaches with its pin in the crosshair... */
const AIMED_REACHES = 0.66;
/** ...and with the phone held level, when a near pin stands higher than that. */
const LEVEL_REACHES = 0.9;

/**
 * A card's width, and how far over its pin's middle its foot is, both for each metre away. It stands
 * on top of its pin, as large as the room over it allows; only over a pin so near that it fills the
 * view does it come down over it. `tall` is its height over its width; `vFovDeg` and `aspect` are
 * the view's; `radius` and `rise` are the pin's and how far its middle is over the eye, for each
 * metre away.
 */
export function cardFit(
  { vFovDeg, aspect }: { vFovDeg: number; aspect: number },
  tall: number,
  { radius, rise }: { radius: number; rise: number },
) {
  const up = Math.tan((vFovDeg * Math.PI) / 360);
  const over = radius * CARD_CLEARS;
  const top = Math.min(up * AIMED_REACHES, up * LEVEL_REACHES - Math.max(0, rise));
  const most = Math.min(CARD_WIDTH, 2 * up * aspect * CARD_FILLS);
  const width = Math.min(most, Math.max(CARD_LEAST, (top - over) / tall));
  return { width, foot: Math.max(-Math.max(0, rise), Math.min(over, top - width * tall)) };
}
