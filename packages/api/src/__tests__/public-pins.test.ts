import { describe, expect, it } from "vitest";

import { updateHotspotFormSchema } from "@wadzzo/schemas/hotspot";
import { updateMapFormSchema } from "@wadzzo/schemas/pin-edit";

import { onPublicMaps } from "../ar/server/hunts";

describe("what fans see", () => {
  it("leaves out pins and hunt spots that haven't started", () => {
    const now = new Date("2026-12-26T00:00:00Z");
    expect(onPublicMaps(now)).toMatchObject({ hidden: false, startDate: { lte: now } });
  });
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
