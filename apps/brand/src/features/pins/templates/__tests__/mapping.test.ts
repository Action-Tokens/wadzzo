import { describe, expect, it } from "vitest";

import { landmarkEnd } from "@wadzzo/schemas/pin-kind";

import {
  hotspotFormToTemplate,
  pinFormToTemplate,
  templateToHotspotForm,
  templateToPinForm,
} from "../mapping";

const start = new Date(2026, 11, 7, 9, 0);

describe("landmark templates", () => {
  it("save without a run length (a landmark never expires)", () => {
    const t = pinFormToTemplate(
      { type: "LANDMARK", startDate: start, endDate: landmarkEnd(start) },
      { mode: "manual", includeLocation: false, durationMinutes: 60 * 24 },
    );
    expect(t.type).toBe("LANDMARK");
    expect(t).not.toHaveProperty("durationMinutes");
  });

  it("make pins that end 100 years after now", () => {
    const now = new Date(2026, 11, 7, 12, 0);
    const { values } = templateToPinForm({ type: "LANDMARK" }, now);
    expect(values.startDate).toEqual(now);
    expect(values.endDate).toEqual(landmarkEnd(now));
  });

  it("other templates keep their run length", () => {
    const t = pinFormToTemplate(
      { type: "EVENT", startDate: start, endDate: new Date(start.getTime() + 3_600_000) },
      { mode: "manual", includeLocation: false },
    );
    expect(t.durationMinutes).toBe(60);
    const { values } = templateToPinForm({ type: "EVENT", durationMinutes: 60 }, start);
    expect(values.endDate).toEqual(new Date(start.getTime() + 3_600_000));
  });
});

describe("the collect game", () => {
  it("is kept by pin and hotspot templates", () => {
    const pin = pinFormToTemplate(
      { collectGame: "safe" },
      { mode: "manual", includeLocation: false },
    );
    expect(templateToPinForm(pin, start).values.collectGame).toBe("safe");
    const hotspot = hotspotFormToTemplate(
      { collectGame: "surprise" },
      { mode: "manual", area: null },
    );
    expect(templateToHotspotForm(hotspot, start).values.collectGame).toBe("surprise");
  });

  it("the default is left out, and opens as the default", () => {
    const t = pinFormToTemplate({ collectGame: null }, { mode: "manual", includeLocation: false });
    expect(t).not.toHaveProperty("collectGame");
    expect(templateToPinForm(t, start).values.collectGame).toBeNull();
  });
});
