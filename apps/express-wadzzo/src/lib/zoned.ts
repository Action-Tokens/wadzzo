// src/lib/zoned.ts — wall-clock times in an IANA time zone ("America/Chicago"), with no library:
// Intl gives the zone's offset at any instant, daylight saving included.

/** Whether `tz` is a time zone this server knows. */
export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

type Wall = { y: number; m: number; d: number; h: number; min: number };

/** The wall-clock date and time in `tz` at `at` (m is 0-based). */
export function wallClock(at: Date, tz: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get("year"), m: get("month") - 1, d: get("day"), h: get("hour"), min: get("minute") };
}

/** How far `tz` is ahead of UTC at `at`, in ms (Chicago in winter: -6 h). */
function offsetMs(at: Date, tz: string): number {
  const w = wallClock(at, tz);
  const asUtc = Date.UTC(w.y, w.m, w.d, w.h, w.min);
  return asUtc - Math.floor(at.getTime() / 60_000) * 60_000;
}

/** The instant a wall-clock time happens in `tz` (m is 0-based; out-of-range days roll over). */
export function zonedTime(y: number, m: number, d: number, h: number, min: number, tz: string) {
  const guess = Date.UTC(y, m, d, h, min);
  let t = guess - offsetMs(new Date(guess), tz);
  // Near a daylight-saving change the offset at the guess can differ from the one at the answer.
  const again = guess - offsetMs(new Date(t), tz);
  if (again !== t) t = again;
  return new Date(t);
}

/** The last moment (23:59:59.999) of a day ("2026-12-13") in `tz`. */
export function endOfDay(day: string, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(zonedTime(y, m - 1, d + 1, 0, 0, tz).getTime() - 1);
}

/** The first moment (00:00) of a day ("2026-12-13") in `tz`. */
export function startOfDay(day: string, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return zonedTime(y, m - 1, d, 0, 0, tz);
}

/** The next time it is `hour`:00 in `tz`, after `now`. */
export function nextAtHour(now: Date, tz: string, hour: number): Date {
  const w = wallClock(now, tz);
  const today = zonedTime(w.y, w.m, w.d, hour, 0, tz);
  return today > now ? today : zonedTime(w.y, w.m, w.d + 1, hour, 0, tz);
}

/** Today's date ("2026-12-10") in `tz`. */
export function localDay(at: Date, tz: string): string {
  const w = wallClock(at, tz);
  return `${w.y}-${String(w.m + 1).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}
