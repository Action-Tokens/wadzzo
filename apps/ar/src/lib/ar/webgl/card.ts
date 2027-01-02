import { pinStatus } from "@wadzzo/ar-core/ar/rarity";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import { formatDistance } from "@wadzzo/platform/units";

import type { HuntPiece } from "../hunts";
import { coverCrop, proxied } from "./puzzlePiece";
import { RARITY_HSL } from "./rarityColor";

/** The card's own pixels; how large it hangs in the world is up to who draws it. */
export const CARD_W = 1024;
export const CARD_H = 500;

/** Where the pin's own picture goes on it. */
const ART = { x: 48, y: 54, w: 250, h: CARD_H - 108, r: 24 } as const;

/**
 * The pin's own picture (its cover) for its card: the coin shows the brand's instead. `onLoad` is
 * called once it can be drawn; if it never loads, its place on the card stays dark.
 */
export function loadCardArt(pin: ArPin, onLoad: (art: HTMLImageElement) => void) {
  if (typeof Image === "undefined" || !pin.imageUrl) return;
  const art = new Image();
  art.crossOrigin = "anonymous";
  art.onload = () => onLoad(art);
  art.src = proxied(pin.imageUrl);
}

/** A pin's card in the AR view, the same whichever engine shows it. */
export function drawPinCard(
  ctx: CanvasRenderingContext2D,
  pin: ArPin,
  piece: HuntPiece | null,
  distanceM: number | null,
  inRange: boolean,
  art: HTMLImageElement | null,
) {
  const [h, s, l] = RARITY_HSL[pin.rarity];
  const rarity = `hsl(${h} ${s * 100}% ${l * 100}%)`;
  const rarityWash = `hsl(${h} ${s * 100}% ${l * 100}% / 0.16)`;
  const status = pinStatus(pin);

  ctx.clearRect(0, 0, CARD_W, CARD_H);
  // Every measurement below is from the top of its own line. The previous
  // version mixed alphabetic baselines with hand-added offsets, which is why
  // rows drifted into each other as soon as a title wrapped to two lines.
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  // Panel
  ctx.fillStyle = "rgba(6, 14, 10, 0.94)";
  roundRect(ctx, 4, 4, CARD_W - 8, CARD_H - 8, 36);
  ctx.fill();
  ctx.strokeStyle = `hsl(${h} ${s * 100}% ${l * 100}% / 0.5)`;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Rarity spine down the leading edge — the same colour language the 2D UI
  // uses, so a pin reads the same in AR as in the collection.
  ctx.fillStyle = rarity;
  roundRect(ctx, 4, 4, 16, CARD_H - 8, 8);
  ctx.fill();

  // The pin's own picture, the whole height of the card.
  ctx.save();
  roundRect(ctx, ART.x, ART.y, ART.w, ART.h, ART.r);
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  ctx.fill();
  if (art) {
    ctx.clip();
    const { repeat, offset } = coverCrop(art.width / art.height, ART.w / ART.h);
    ctx.drawImage(
      art,
      offset[0] * art.width,
      offset[1] * art.height,
      repeat[0] * art.width,
      repeat[1] * art.height,
      ART.x,
      ART.y,
      ART.w,
      ART.h,
    );
  }
  ctx.restore();

  const padX = ART.x + ART.w + 34;
  const right = CARD_W - 56;
  const width = right - padX;
  let y = 54;

  // ── Row 1: rarity chip, and status chip pinned to the right ───────────
  const chipH = 54;
  ctx.font = "700 27px ui-sans-serif, system-ui, sans-serif";
  pill(
    ctx,
    padX,
    y,
    piece ? `SPOT ${piece.index + 1} OF ${piece.count}` : pin.rarity.toUpperCase(),
    rarityWash,
    rarity,
    chipH,
  );

  const locked = pin.locked;
  const statusText = locked
    ? "LOCKED"
    : status === "collected"
      ? "COLLECTED"
      : status === "depleted"
        ? "ALL CLAIMED"
        : status === "expired"
          ? "EXPIRED"
          : inRange
            ? "IN RANGE"
            : "TOO FAR";
  const good = !locked && status === "collectible" && inRange;
  const statusFg = locked
    ? "rgb(255, 196, 128)"
    : good
      ? "rgb(122, 255, 170)"
      : "rgba(198, 224, 208, 0.85)";
  const statusBg = locked
    ? "rgba(255, 196, 128, 0.15)"
    : good
      ? "rgba(122, 255, 170, 0.15)"
      : "rgba(198, 224, 208, 0.1)";

  const statusW = ctx.measureText(statusText).width + 44;
  pill(ctx, right - statusW, y, statusText, statusBg, statusFg, chipH);

  y += chipH + 30;

  // ── Row 2: title ──────────────────────────────────────────────────────
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 54px ui-sans-serif, system-ui, sans-serif";
  y = wrapTop(ctx, pin.title, padX, y, width, 64, 2);

  // ── Row 3: brand ──────────────────────────────────────────────────────
  y += 10;
  ctx.font = "500 29px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "rgba(198, 224, 208, 0.66)";
  ctx.fillText(truncate(ctx, piece?.title ?? pin.brandName, width), padX, y);
  y += 50;

  // ── Row 4: distance, and how much of the drop is left ──────────────────
  // Same convention `PinSheet` uses in the 2D collection view — a plain
  // count against the group's cap, or no denominator at all for a group
  // whose creator left it open. Right-aligned against the same `right` edge
  // the status chip above already uses, so the two numeric facts read as a
  // pair rather than two unrelated lines.
  const remainingText = piece
    ? ""
    : pin.supply != null
      ? `${pin.remaining} of ${pin.supply.toLocaleString()} left`
      : `${pin.remaining.toLocaleString()} left`;

  if (distanceM != null) {
    ctx.font = "700 42px ui-sans-serif, system-ui, sans-serif";
    ctx.fillStyle = rarity;
    ctx.fillText(`${formatDistance(distanceM)} away`, padX, y);
  }
  ctx.font = "600 26px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "rgba(198, 224, 208, 0.6)";
  ctx.fillText(remainingText, right - ctx.measureText(remainingText).width, y + 10);
  y += 58;

  // ── Row 5: the one line that says what to do about it ─────────────────
  // With the padlock gone from the coin, this is now the *only* place a
  // locked pin explains itself, so the reason gets priority over the
  // generic prompt whenever there is one.
  const note = locked
    ? (pin.lockReason ?? "Locked — you can't collect this one yet.")
    : status === "collected"
      ? "Already in your collection."
      : status === "collectible"
        ? inRange
          ? pin.game
            ? `${pin.game.name}: win it to collect.`
            : "Tap Capture to collect it."
          : "Walk closer to capture."
        : "";

  // The threshold is deliberately close to the card's own bottom edge, not
  // a generous margin — this note is the *only* place a locked pin explains
  // itself now that the coin carries no badge, so it should draw unless
  // there is truly no room left, not just when the layout ran long.
  if (note && y < CARD_H - 40) {
    ctx.font = "500 27px ui-sans-serif, system-ui, sans-serif";
    ctx.fillStyle = locked ? "rgba(255, 196, 128, 0.9)" : "rgba(198, 224, 208, 0.6)";
    wrapTop(ctx, note, padX, y, width, 34, 2);
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Draw `text` wrapped to `maxWidth`, at most `maxLines`, with `textBaseline`
 * set to "top". Returns the y the *next* row should start at, so callers can
 * flow down the card without knowing how many lines this took.
 */
function wrapTop(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = "";
  let drawn = 0;
  let cursorY = y;

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      drawn += 1;
      if (drawn === maxLines) {
        ctx.fillText(truncate(ctx, `${line}…`, maxWidth), x, cursorY);
        return cursorY + lineHeight;
      }
      ctx.fillText(line, x, cursorY);
      cursorY += lineHeight;
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) {
    ctx.fillText(truncate(ctx, line, maxWidth), x, cursorY);
    cursorY += lineHeight;
  }
  return cursorY;
}

/** A rounded chip with vertically-centred text. Returns its width. */
function pill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  fg: string,
  h: number,
): number {
  const w = ctx.measureText(text).width + 44;
  ctx.fillStyle = bg;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();

  const prev = ctx.textBaseline;
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + 22, y + h / 2);
  ctx.textBaseline = prev;
  return w;
}

/** Shorten with an ellipsis until it fits `maxWidth`. */
function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}
