"use client";

import { useEffect, useRef } from "react";

import { AppError, ErrorCodes } from "@wadzzo/errors";
import {
  PAPER_HEIGHT,
  PAPER_WIDTH,
  paperLayout,
  type DrawingKind,
  type HuntPicture,
  type PaperPoint,
} from "@wadzzo/geo/hunt-paper";
import { cn } from "@wadzzo/ui/lib/cn";

/**
 * The treasure map picture (docs/hunts): old paper on a table, dashed lines, small ink drawings and
 * the hunt's name, all drawn here. Nothing in it comes from Mapbox (its terms don't allow keeping
 * a picture of its maps), so it can be saved once and shown to everyone.
 */

/** Drawn at this size and scaled up, so line widths read the same at any size. */
const W = 354;
const H = 600;
const SHEET = { x: 16, y: 50, w: 322, h: 450 };
const INK = "#4a2b12";
const TITLE_WIDTH = 196;
const FONT = 'Georgia, "Times New Roman", serif';
const MAX_JPEG_BYTES = 500_000;

type Ctx = CanvasRenderingContext2D;

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const line = (c: Ctx, ...points: PaperPoint[]) => {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
};
const circle = (c: Ctx, x: number, y: number, r: number) => {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
};

/** One small ink drawing with its middle at (x, y), about 30 units wide. */
export function drawStamp(c: Ctx, kind: DrawingKind, x: number, y: number, scale = 1) {
  const shape = (fill: string, closed: boolean, ...points: PaperPoint[]) => {
    line(c, ...points);
    if (closed) c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.stroke();
  };
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.strokeStyle = "#5b3a1c";
  c.lineWidth = 1.3;
  c.lineJoin = c.lineCap = "round";
  if (kind === "tree") {
    shape("#93a05f", true, [0, -14], [8, 3], [-8, 3]);
    line(c, [0, 3], [0, 9]);
    c.stroke();
  } else if (kind === "house") {
    c.fillStyle = "#f6e6bd";
    c.fillRect(-8, -3, 16, 11);
    c.strokeRect(-8, -3, 16, 11);
    shape("#c56a50", true, [-11, -3], [0, -13], [11, -3]);
  } else if (kind === "hills") {
    shape("#caa066", false, [-4, 8], [9, -15], [24, 8]);
    shape("#caa066", false, [-22, 8], [-9, -8], [3, 8]);
    line(c, [9, -15], [13, -4], [10, 1]);
    c.stroke();
  } else if (kind === "water") {
    c.strokeStyle = "#3f6f7c";
    c.lineWidth = 1.7;
    [-5, 4].forEach((top, row) => {
      c.beginPath();
      c.moveTo(-15 + row * 5, top);
      for (let wave = 0; wave < 3; wave++) {
        const left = -15 + row * 5 + wave * 10;
        c.quadraticCurveTo(left + 2, top - 5, left + 5, top);
        c.quadraticCurveTo(left + 8, top + 3, left + 10, top);
      }
      c.stroke();
    });
  } else if (kind === "puzzle") {
    // A gold jigsaw piece: knobs out on the top and right, notches in on the bottom and left.
    c.translate(-2, 1);
    c.beginPath();
    c.moveTo(-10, -10);
    c.lineTo(-3, -10);
    c.bezierCurveTo(-6, -18, 6, -18, 3, -10);
    c.lineTo(10, -10);
    c.lineTo(10, -3);
    c.bezierCurveTo(18, -6, 18, 6, 10, 3);
    c.lineTo(10, 10);
    c.lineTo(3, 10);
    c.bezierCurveTo(5, 4, -5, 4, -3, 10);
    c.lineTo(-10, 10);
    c.lineTo(-10, 3);
    c.bezierCurveTo(-4, 5, -4, -5, -10, -3);
    c.closePath();
    c.fillStyle = "#e0b04f";
    c.fill();
    c.stroke();
  } else {
    shape("#fff4d6", true, [1, -17], [1, 1], [14, 1]);
    shape("#fff4d6", true, [-2, -12], [-2, 1], [-11, 1]);
    c.beginPath();
    c.moveTo(-15, 4);
    c.lineTo(16, 4);
    c.quadraticCurveTo(12, 13, 6, 13);
    c.lineTo(-7, 13);
    c.quadraticCurveTo(-13, 12, -15, 4);
    c.fillStyle = "#9a6236";
    c.fill();
    c.stroke();
  }
  c.restore();
}

/** The empty sheet of paper on its table. The same every time. */
function drawSheet(c: Ctx) {
  const random = seeded(42);
  // Table boards.
  for (let y = 0, i = 0; y < H; i++) {
    const board = 52 + random() * 26;
    c.fillStyle = ["#33231a", "#2b1d15", "#3a281d"][i % 3]!;
    c.fillRect(0, y, W, board);
    c.strokeStyle = "#0006";
    c.lineWidth = 2;
    line(c, [0, y], [W, y]);
    c.stroke();
    c.lineWidth = 1;
    for (let grain = 0; grain < 9; grain++) {
      const at = y + random() * board;
      c.strokeStyle = grain % 2 ? "#ffffff0b" : "#00000030";
      c.beginPath();
      c.moveTo(0, at);
      c.bezierCurveTo(
        W * 0.3,
        at + random() * 8 - 4,
        W * 0.6,
        at + random() * 8 - 4,
        W,
        at + random() * 6 - 3,
      );
      c.stroke();
    }
    y += board;
  }
  // The sheet, with a slightly torn edge.
  const { x, y, w, h } = SHEET;
  const steps = 46;
  const torn = () => (random() - 0.5) * 7;
  const at = (i: number) => i / steps;
  const sides: ((i: number) => PaperPoint)[] = [
    (i) => [x + w * at(i), y + torn()],
    (i) => [x + w + torn(), y + h * at(i)],
    (i) => [x + w * (1 - at(i)), y + h + torn()],
    (i) => [x + torn(), y + h * (1 - at(i))],
  ];
  const sheet = new Path2D();
  sides.forEach((side, s) => {
    for (let i = 0; i < steps; i++) {
      const p = side(i);
      if (s || i) sheet.lineTo(...p);
      else sheet.moveTo(...p);
    }
  });
  sheet.closePath();
  c.save();
  c.shadowColor = "#000c";
  c.shadowBlur = 20 * c.getTransform().a;
  c.shadowOffsetY = 8 * c.getTransform().a;
  c.fillStyle = "#e6c88c";
  c.fill(sheet);
  c.restore();
  c.save();
  c.clip(sheet);
  const glow = c.createRadialGradient(
    x + w * 0.45,
    y + h * 0.45,
    20,
    x + w / 2,
    y + h / 2,
    h * 0.72,
  );
  glow.addColorStop(0, "#f6e4b6");
  glow.addColorStop(0.6, "#e8ca8c");
  glow.addColorStop(1, "#b98645");
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    const sx = x + random() * w;
    const sy = y + random() * h;
    const r = 8 + random() * 46;
    const stain = c.createRadialGradient(sx, sy, 0, sx, sy, r);
    stain.addColorStop(0, i % 3 ? "#9c651f1c" : "#fff3cf38");
    stain.addColorStop(1, i % 3 ? "#9c651f00" : "#fff3cf00");
    c.fillStyle = stain;
    c.fillRect(sx - r, sy - r, r * 2, r * 2);
  }
  c.strokeStyle = "#6b3d1240";
  c.lineWidth = 9;
  c.stroke(sheet);
  // Folds.
  c.strokeStyle = "#00000012";
  c.lineWidth = 1.5;
  for (const u of [0.33, 0.66]) {
    line(c, [x + u * w, y], [x + u * w, y + h]);
    c.stroke();
  }
  line(c, [x, y + h / 2], [x + w, y + h / 2]);
  c.stroke();
  c.restore();
}

/** The sheet is the same for every hunt and slow to draw: kept per size. */
const sheets = new Map<number, HTMLCanvasElement>();
function sheetAt(width: number) {
  const kept = sheets.get(width);
  if (kept) return kept;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round((width * H) / W);
  const c = canvas.getContext("2d")!;
  c.scale(width / W, width / W);
  drawSheet(c);
  // The preview's size changes with the window: don't keep them all.
  if (sheets.size > 4) sheets.clear();
  sheets.set(width, canvas);
  return canvas;
}

/** Draws the map over the whole canvas. Without a picture (no start yet): the empty paper. */
export function drawPaper(canvas: HTMLCanvasElement, picture: HuntPicture | null, title: string) {
  const c = canvas.getContext("2d");
  if (!c) return;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(sheetAt(canvas.width), 0, 0);
  c.scale(canvas.width / W, canvas.width / W);

  // The name, as large as fits left of where fans see the compass.
  c.fillStyle = INK;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  let size = 23;
  do c.font = `italic 700 ${size}px ${FONT}`;
  while (c.measureText(title).width > TITLE_WIDTH && --size > 11);
  c.fillText(title, SHEET.x + 22, SHEET.y + 46, TITLE_WIDTH);
  if (!picture) return;

  const layout = paperLayout(picture);
  const put = ([x, y]: PaperPoint): PaperPoint => [x * W, y * H];
  for (const d of layout.drawings) drawStamp(c, d.kind, ...put(d.at), 1.12);

  c.strokeStyle = INK;
  c.lineWidth = 2.5;
  c.lineCap = c.lineJoin = "round";
  c.setLineDash([8, 7]);
  for (const l of layout.lines) {
    line(c, ...l.map(put));
    c.stroke();
  }
  c.setLineDash([]);

  // The start: a flag.
  const [fx, fy] = put(layout.start);
  c.lineWidth = 2.2;
  line(c, [fx, fy], [fx, fy - 24]);
  c.stroke();
  line(c, [fx, fy - 24], [fx + 16, fy - 18.5], [fx, fy - 13]);
  c.fillStyle = "#1d64c8";
  c.fill();
  circle(c, fx, fy, 3.4);
  c.fillStyle = INK;
  c.fill();

  const last = layout.spots.length - 1;
  layout.spots.forEach((p, i) => {
    const [x, y] = put(p);
    if (i === last) {
      // X marks the end.
      c.strokeStyle = "#b3261e";
      c.lineWidth = 6.5;
      line(c, [x - 10, y - 12], [x + 11, y + 11]);
      c.stroke();
      line(c, [x + 11, y - 13], [x - 10, y + 12]);
      c.stroke();
      return;
    }
    const r = layout.spots.length > 14 ? 7.5 : 10;
    circle(c, x, y, r);
    c.fillStyle = "#f8e9c2";
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 1.8;
    c.stroke();
    c.fillStyle = INK;
    c.font = `700 ${r * 1.2}px ${FONT}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String(i + 1), x, y + 0.6);
  });
}

/** The finished map as the picture that is saved: 1062 x 1800, a JPEG under about 500 KB. */
export async function paperJpeg(picture: HuntPicture): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = PAPER_WIDTH;
  canvas.height = PAPER_HEIGHT;
  drawPaper(canvas, picture, picture.title);
  let blob: Blob | null = null;
  for (const quality of [0.85, 0.7, 0.55]) {
    blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= MAX_JPEG_BYTES) break;
  }
  if (!blob)
    throw new AppError(ErrorCodes.INTERNAL, {
      message: "This browser couldn't draw the map. Try another one.",
    });
  return new File([blob], "treasure-map.jpg", { type: "image/jpeg" });
}

/** The map as it would be saved now, redrawn as the brand works. */
export function PaperPreview({
  picture,
  title,
  className,
}: {
  picture: HuntPicture | null;
  title: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(
      () => ref.current && drawPaper(ref.current, picture, title),
    );
    return () => cancelAnimationFrame(frame);
  }, [picture, title]);
  return (
    <canvas
      ref={ref}
      width={PAPER_WIDTH / 1.5}
      height={PAPER_HEIGHT / 1.5}
      role="img"
      aria-label="Preview of the treasure map"
      className={cn("aspect-[354/600] w-full rounded-xl", className)}
    />
  );
}

/** One of the ink drawings, on its own (the toolbar and the live map). */
export function Stamp({ kind, size = 34 }: { kind: DrawingKind; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 100, 100);
    // Hills are wider than the rest.
    const fit = kind === "hills" ? 1.8 : 2.4;
    drawStamp(c, kind, kind === "water" ? 44 : 49, 55, fit);
  }, [kind]);
  return (
    <canvas ref={ref} width={100} height={100} style={{ width: size, height: size }} aria-hidden />
  );
}
