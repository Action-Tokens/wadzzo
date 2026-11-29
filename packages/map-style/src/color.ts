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
