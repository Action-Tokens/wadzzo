import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import { autoCollectTarget, createAutoCollectTimer, AUTO_COLLECT_DELAY_MS } from "./autoCollect";

const at = { lat: 41.8473, lng: -90.1896 };
const pin = (over: Partial<ArPin>): ArPin =>
  ({
    id: "p",
    title: "Drop",
    lat: at.lat,
    lng: at.lng,
    autoCollect: true,
    collected: false,
    locked: false,
    remaining: 10,
    hunt: null,
    ...over,
  }) as ArPin;

describe("createAutoCollectTimer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("takes a drop once even while GPS keeps updating faster than the delay", () => {
    const fire = vi.fn<(p: ArPin) => void>();
    const timer = createAutoCollectTimer(fire);
    const a = pin({ id: "a" });
    // A phone reports its position about once a second; each report aims at the same drop again.
    for (let t = 0; t < 5; t++) {
      timer.aim({ ...a });
      vi.advanceTimersByTime(1_000);
    }
    expect(fire).toHaveBeenCalledTimes(1);
    expect(fire.mock.calls[0]![0].id).toBe("a");
  });

  it("waits the delay before taking a drop", () => {
    const fire = vi.fn<(p: ArPin) => void>();
    const timer = createAutoCollectTimer(fire);
    timer.aim(pin({ id: "a" }));
    vi.advanceTimersByTime(AUTO_COLLECT_DELAY_MS - 1);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("drops the wait when the fan walks out of range before the delay", () => {
    const fire = vi.fn<(p: ArPin) => void>();
    const timer = createAutoCollectTimer(fire);
    timer.aim(pin({ id: "a" }));
    vi.advanceTimersByTime(500);
    timer.aim(null);
    vi.advanceTimersByTime(5_000);
    expect(fire).not.toHaveBeenCalled();
  });

  it("moves on to the next drop, and tries a drop again only after the aim left it", () => {
    const fire = vi.fn<(p: ArPin) => void>();
    const timer = createAutoCollectTimer(fire);
    timer.aim(pin({ id: "a" }));
    vi.advanceTimersByTime(AUTO_COLLECT_DELAY_MS);
    // Still aimed at "a" (say the claim failed): no second try, so no stream of error messages.
    timer.aim(pin({ id: "a" }));
    vi.advanceTimersByTime(5_000);
    timer.aim(pin({ id: "b" }));
    vi.advanceTimersByTime(AUTO_COLLECT_DELAY_MS);
    timer.aim(pin({ id: "a" }));
    vi.advanceTimersByTime(AUTO_COLLECT_DELAY_MS);
    expect(fire.mock.calls.map((c) => c[0].id)).toEqual(["a", "b", "a"]);
  });

  it("stops for good", () => {
    const fire = vi.fn<(p: ArPin) => void>();
    const timer = createAutoCollectTimer(fire);
    timer.aim(pin({ id: "a" }));
    timer.stop();
    vi.advanceTimersByTime(5_000);
    expect(fire).not.toHaveBeenCalled();
  });
});

describe("autoCollectTarget", () => {
  it("picks an auto-collect drop in range", () => {
    expect(autoCollectTarget([pin({ id: "a" })], at)?.id).toBe("a");
  });

  it("never picks a hunt spot, a drop that isn't auto-collect, or one out of range", () => {
    const hunt = { id: "h", title: "Hunt", position: 1, total: 3 };
    const far = { lat: at.lat + 0.01, lng: at.lng };
    expect(
      autoCollectTarget(
        [
          pin({ id: "spot", hunt }),
          pin({ id: "manual", autoCollect: false }),
          pin({ id: "far", ...far }),
        ],
        at,
      ),
    ).toBeNull();
  });

  it("skips drops already collected", () => {
    expect(autoCollectTarget([pin({ id: "a", collected: true })], at)).toBeNull();
  });
});
