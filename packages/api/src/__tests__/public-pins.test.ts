import { describe, expect, it } from "vitest";

import { FILL_SCHEMAS } from "@wadzzo/schemas/ai-forms";
import { updateHotspotFormSchema } from "@wadzzo/schemas/hotspot";
import { updateMapFormSchema } from "@wadzzo/schemas/pin-edit";

import { onPublicMaps } from "../ar/server/hunts";

describe("what fans see", () => {
  it("leaves out pins and hunt spots that haven't started", () => {
    const now = new Date("2026-12-26T00:00:00Z");
    expect(onPublicMaps(now)).toMatchObject({ hidden: false, startDate: { lte: now } });
  });
});

describe("the AI's answers", () => {
  it.each(["pin", "hotspot"] as const)(
    "%s: a limit starts at 1, and 999999 is unlimited",
    (kind) => {
      const limit = FILL_SCHEMAS[kind].shape.pinCollectionLimit;
      expect(limit.safeParse(0).success).toBe(false);
      expect(limit.safeParse(999_999).success).toBe(true);
    },
  );
});

describe("pin and hotspot forms", () => {
  it("refuse a latitude past the poles", () => {
    const pin = { pinId: "p", lat: 41, lng: -90, title: "Troll", autoCollect: false };
    expect(updateMapFormSchema.safeParse(pin).success).toBe(true);
    expect(updateMapFormSchema.safeParse({ ...pin, lat: 120 }).success).toBe(false);
  });

  it("refuse a hotspot limit of 0", () => {
    const form = { title: "Coffee", hotspotStartDate: new Date(), hotspotEndDate: new Date() };
    expect(updateHotspotFormSchema.safeParse({ ...form, limit: 0 }).success).toBe(false);
    expect(updateHotspotFormSchema.safeParse({ ...form, limit: 999_999 }).success).toBe(true);
  });
});
