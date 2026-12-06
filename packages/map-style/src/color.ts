import { Color } from "@mapbox/mapbox-gl-style-spec";

const hex2 = (n: number) =>
  Math.round(Math.min(1, Math.max(0, n)) * 255)
    .toString(16)
    .padStart(2, "0");

/** Any CSS colour → "#rrggbb" + alpha (0–1); null if it isn't a colour (e.g. an expression). */
export function parseColor(value: unknown): { hex: string; alpha: number } | null {
  if (typeof value !== "string") return null;
  const c = Color.parse(value);
  if (!c) return null;
  return { hex: `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`, alpha: c.a };
}

/** "#rrggbb" (+ alpha) → the colour string we store: hex when opaque, rgba() otherwise. */
export function formatColor(hex: string, alpha = 1): string {
  if (alpha >= 1) return hex.toLowerCase();
  const c = Color.parse(hex);
  if (!c) return hex;
  const to255 = (n: number) => Math.round(n * 255);
  return `rgba(${to255(c.r)}, ${to255(c.g)}, ${to255(c.b)}, ${Math.round(alpha * 100) / 100})`;
}

/* ------------------------------------------- bulk colour changes ------------------------------ */

type Rgba = { r: number; g: number; b: number; a: number };
type Hsl = { h: number; s: number; l: number };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Any CSS colour → straight (not premultiplied) 0–1 channels; null if it isn't a colour. */
function toRgba(value: string): Rgba | null {
  const c = Color.parse(value);
  if (!c) return null;
  // Colour objects keep red, green and blue multiplied by alpha.
  const k = c.a > 0 ? 1 / c.a : 0;
  return { r: clamp01(c.r * k), g: clamp01(c.g * k), b: clamp01(c.b * k), a: c.a };
}

function fromRgba({ r, g, b, a }: Rgba): string {
  return formatColor(`#${hex2(r)}${hex2(g)}${hex2(b)}`, a);
}

export function rgbToHsl({ r, g, b }: Rgba): Hsl {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function hslToRgb({ h, s, l }: Hsl, a: number): Rgba {
  const hue = (((h % 360) + 360) % 360) / 360;
  if (s === 0) return { r: l, g: l, b: l, a };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const x = (t + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return { r: channel(hue + 1 / 3), g: channel(hue), b: channel(hue - 1 / 3), a };
}

/** A colour's hue (0–360), saturation and lightness (0–1); null if it isn't a colour. */
export function colorHsl(value: string): Hsl | null {
  const c = toRgba(value);
  return c ? rgbToHsl(c) : null;
}

export type ColorAdjust = {
  /** Degrees to turn on the colour wheel (+ is toward orange → green → blue). */
  hue?: number;
  /** Multiplies saturation (1 = same, 0 = grey). */
  saturation?: number;
  /** Multiplies lightness (below 1 darkens, above 1 lightens). */
  lightness?: number;
  /** Blends toward a colour: amount 0 = none, 1 = fully that colour. */
  tint?: { color: string; amount: number };
};

/** One colour with the adjustment applied (alpha kept), or null if it isn't a colour. */
export function adjustColor(value: string, adjust: ColorAdjust): string | null {
  const c = toRgba(value);
  if (!c) return null;
  const hsl = rgbToHsl(c);
  const moved = hslToRgb(
    {
      h: hsl.h + (adjust.hue ?? 0),
      s: clamp01(hsl.s * (adjust.saturation ?? 1)),
      l: clamp01(hsl.l * (adjust.lightness ?? 1)),
    },
    c.a,
  );
  const t = adjust.tint ? toRgba(adjust.tint.color) : null;
  if (adjust.tint && t) {
    const k = clamp01(adjust.tint.amount);
    moved.r += (t.r - moved.r) * k;
    moved.g += (t.g - moved.g) * k;
    moved.b += (t.b - moved.b) * k;
  }
  return fromRgba(moved);
}

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/**
 * Moves a colour from the `from` family toward `to`: a colour within `tolerance` degrees of
 * `from`'s hue (and not grey) takes `to`'s hue, with its own distance from `from` kept, and the
 * saturation and lightness difference between the two. Other colours come back unchanged.
 * Null if `value` isn't a colour.
 */
export function recolorColor(
  value: string,
  from: string,
  to: string,
  tolerance = 30,
): string | null {
  const c = toRgba(value);
  const a = colorHsl(from);
  const b = colorHsl(to);
  if (!c || !a || !b) return null;
  const h = rgbToHsl(c);
  if (h.s < 0.08 || hueGap(h.h, a.h) > tolerance) return value;
  return fromRgba(
    hslToRgb(
      {
        h: b.h + (h.h - a.h),
        s: clamp01(a.s > 0.05 ? h.s * (b.s / a.s) : b.s),
        l: clamp01(h.l + (b.l - a.l)),
      },
      c.a,
    ),
  );
}

/**
 * Applies `fn` to every colour a value can output: a plain colour, the outputs of interpolate /
 * step / match / case (not their inputs or match labels), legacy `{ stops }` functions, and the
 * arguments of other expressions. `fn` returns the new colour, or null to leave one alone.
 */
export function mapColors(value: unknown, fn: (color: string) => string | null): unknown {
  if (typeof value === "string") return fn(value) ?? value;
  if (value && typeof value === "object" && !Array.isArray(value) && "stops" in value) {
    const f = value as { stops: [unknown, unknown][] };
    return { ...f, stops: f.stops.map(([z, v]) => [z, mapColors(v, fn)]) };
  }
  if (!Array.isArray(value) || typeof value[0] !== "string") return value;
  const [op, ...args] = value as [string, ...unknown[]];
  const at = (indexes: (i: number, n: number) => boolean) =>
    args.map((v, i) => (indexes(i, args.length) ? mapColors(v, fn) : v));
  switch (op) {
    case "literal":
      return value;
    case "interpolate":
    case "interpolate-hcl":
    case "interpolate-lab":
      // [op, interpolation, input, stop, out, stop, out…]: outputs sit at 3, 5, 7… of args.
      return [op, ...at((i) => i >= 3 && i % 2 === 1)];
    case "step":
      // ["step", input, out0, stop, out…]
      return [op, ...at((i) => i === 1 || (i >= 3 && i % 2 === 1))];
    case "match":
      // ["match", input, label, out, label, out…, fallback]: outputs sit at 2, 4, 6… and last.
      return [op, ...at((i, n) => (i >= 2 && i % 2 === 0) || i === n - 1)];
    case "case":
      // ["case", cond, out, cond, out…, fallback]
      return [op, ...at((i, n) => i % 2 === 1 || i === n - 1)];
    default:
      return [op, ...args.map((v) => mapColors(v, fn))];
  }
}

/* ------------------------------------------- palette from an image ---------------------------- */

/** Most colours a palette may have (Ask AI's palette input). */
export const MAX_PALETTE = 5;

/**
 * An image's main colours, most common first, as hex: RGBA pixels (a canvas's ImageData) bucketed
 * at 4 bits a channel, nearly transparent pixels ignored, and colours too close to one already
 * picked skipped so the palette isn't five shades of the sky.
 */
export function paletteFromPixels(rgba: ArrayLike<number>, count = MAX_PALETTE): string[] {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue;
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const s = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    s.n++;
    s.r += r;
    s.g += g;
    s.b += b;
    buckets.set(key, s);
  }
  const picked: { r: number; g: number; b: number }[] = [];
  for (const s of [...buckets.values()].sort((a, b) => b.n - a.n)) {
    const c = { r: s.r / s.n, g: s.g / s.n, b: s.b / s.n };
    // Distance in RGB (0–441): under 48 reads as the same colour.
    if (picked.some((p) => Math.hypot(p.r - c.r, p.g - c.g, p.b - c.b) < 48)) continue;
    picked.push(c);
    if (picked.length >= count) break;
  }
  const h = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return picked.map((c) => `#${h(c.r)}${h(c.g)}${h(c.b)}`);
}
