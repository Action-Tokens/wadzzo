/**
 * Multiply a numeric paint/layout value by k without breaking zoom expressions: the outputs of
 * interpolate / step / match / case are scaled (zoom must stay the outermost expression), legacy
 * `{ stops }` functions get their stop values scaled, anything else becomes ["*", k, value].
 */
export function scaleValue(value: unknown, k: number): unknown {
  if (k === 1) return value;
  if (typeof value === "number") return round(value * k);
  if (Array.isArray(value) && typeof value[0] === "string") {
    const [op, ...args] = value as [string, ...unknown[]];
    switch (op) {
      case "interpolate":
      case "interpolate-hcl":
      case "interpolate-lab": {
        // [op, interpolation, input, stop, out, stop, out, ...]
        const [interp, input, ...stops] = args;
        return [op, interp, input, ...stops.map((v, i) => (i % 2 === 1 ? scaleValue(v, k) : v))];
      }
      case "step": {
        // ["step", input, out0, stop, out, ...]
        const [input, ...rest] = args;
        return [op, input, ...rest.map((v, i) => (i % 2 === 0 ? scaleValue(v, k) : v))];
      }
      case "match": {
        // ["match", input, label, out, label, out, ..., fallback]
        const [input, ...rest] = args;
        return [
          op,
          input,
          ...rest.map((v, i) => (i % 2 === 1 || i === rest.length - 1 ? scaleValue(v, k) : v)),
        ];
      }
      case "case": {
        // ["case", cond, out, cond, out, ..., fallback]
        return [
          op,
          ...args.map((v, i) => (i % 2 === 1 || i === args.length - 1 ? scaleValue(v, k) : v)),
        ];
      }
      default:
        return ["*", k, value];
    }
  }
  if (value && typeof value === "object" && "stops" in value) {
    const fn = value as { stops: [unknown, unknown][] };
    return { ...fn, stops: fn.stops.map(([z, v]) => [z, scaleValue(v, k)]) };
  }
  return value;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
