import { describe, expect, it } from "vitest";

import { updateMapFormSchema } from "@wadzzo/schemas/pin-edit";

import { newPinData, type NewPinFields } from "../server/pin-create";

const fields: NewPinFields = {
  creatorId: "BRAND_A",
  platformId: "wadzzo",
  lat: 41,
  lng: -90,
  radius: 50,
  pinNumber: 1,
  title: "Lock and Dam",
  description: "",
  startDate: new Date("2026-12-26T00:00:00Z"),
  endDate: new Date("2026-12-27T00:00:00Z"),
  autoCollect: false,
  pinCollectionLimit: 999_999,
};

describe("a pin's type", () => {
  it.each(["LANDMARK", "EVENT", "OTHER"] as const)("%s is saved on a new pin", async (type) => {
    expect((await newPinData({} as never, { ...fields, type })).type).toBe(type);
  });

  it("is General when none is given", async () => {
    expect((await newPinData({} as never, fields)).type).toBe("OTHER");
  });

  it("stays as it was when an edit doesn't send one", () => {
    const edit = { pinId: "p", lat: 41, lng: -90, title: "Lock and Dam", autoCollect: false };
    expect(updateMapFormSchema.parse(edit).type).toBeUndefined();
    expect(updateMapFormSchema.parse({ ...edit, type: "LANDMARK" }).type).toBe("LANDMARK");
  });
});
