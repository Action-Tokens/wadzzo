import { describe, expect, it } from "vitest";

import { PIN_TYPE_LABEL } from "../embed";
import {
  dayAfter,
  hasNoExpiry,
  isLandmark,
  landmarkEnd,
  pinKindChoices,
  pinTypeLabel,
} from "../pin-kind";

describe("pin kind", () => {
  it("a landmark ends 100 calendar years after it starts, same time of day", () => {
    const end = landmarkEnd(new Date(2026, 11, 7, 9, 30));
    expect(end).toEqual(new Date(2126, 11, 7, 9, 30));
  });

  it("unticking Landmark ends the pin a day after it starts", () => {
    expect(dayAfter(new Date(2026, 11, 7, 9, 30)).getTime()).toBe(
      new Date(2026, 11, 7, 9, 30).getTime() + 24 * 60 * 60 * 1000,
    );
  });

  it("an end 50+ years away counts as no expiry date", () => {
    const now = new Date(2026, 11, 7);
    expect(hasNoExpiry(new Date(2076, 11, 7), now)).toBe(true);
    expect(hasNoExpiry(new Date(2126, 11, 7).toISOString(), now)).toBe(true);
    expect(hasNoExpiry(new Date(2075, 11, 7), now)).toBe(false);
    expect(hasNoExpiry(null, now)).toBe(false);
    expect(hasNoExpiry(undefined, now)).toBe(false);
  });

  it("Other reads General; the rest are capitalised", () => {
    expect(pinTypeLabel("OTHER")).toBe("General");
    expect(pinTypeLabel("EVENT")).toBe("Event");
    expect(pinTypeLabel("LANDMARK")).toBe("Landmark");
    expect(PIN_TYPE_LABEL.OTHER).toBe("General");
  });

  it("the picker offers General and Event, plus an older type the pin already has", () => {
    expect(pinKindChoices()).toEqual(["OTHER", "EVENT"]);
    expect(pinKindChoices("EVENT")).toEqual(["OTHER", "EVENT"]);
    expect(pinKindChoices("LAUNCH")).toEqual(["OTHER", "EVENT", "LAUNCH"]);
    expect(pinKindChoices("LANDMARK")).toEqual(["OTHER", "EVENT"]);
  });

  it("the Landmark tick follows the type", () => {
    expect(isLandmark("LANDMARK")).toBe(true);
    expect(isLandmark("OTHER")).toBe(false);
    expect(isLandmark(undefined)).toBe(false);
  });
});
