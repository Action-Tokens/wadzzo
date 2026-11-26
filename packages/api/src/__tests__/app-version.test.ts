import { describe, expect, it, vi } from "vitest";

vi.mock("@wadzzo/db/server", () => ({ db: {} }));

import { kindFor, notesFrom, parseVersion, pickRelease, updateKind } from "../ar/mobile/version";

const v = (s: string) => parseVersion(s)!;

describe("app version rules (A.B.C)", () => {
  it("forces an update for a newer A or B", () => {
    expect(updateKind(v("6.1.0"), v("6.2.0"))).toBe("force");
    expect(updateKind(v("6.1.9"), v("7.0.0"))).toBe("force");
  });
  it("only suggests one for a newer C", () => {
    expect(updateKind(v("6.2.0"), v("6.2.1"))).toBe("suggest");
  });
  it("asks nothing of a build that's current or ahead (in review)", () => {
    expect(updateKind(v("6.2.0"), v("6.2.0"))).toBe("none");
    expect(updateKind(v("6.3.0"), v("6.2.4"))).toBe("none");
  });
  it("reads short versions and rejects junk", () => {
    expect(parseVersion("6.2")).toEqual([6, 2, 0]);
    expect(parseVersion("abc")).toBeNull();
  });
  it("takes the first three bullets of the store notes", () => {
    expect(
      notesFrom("New in this version:\n\n• Trails on the map.\n• Map layers.\n• Shapes.\n• More."),
    ).toEqual(["Trails on the map.", "Map layers.", "Shapes."]);
  });
});

describe("store vs TestFlight", () => {
  const rel = (version: string, build: number | null = null, force = false) => ({
    version: v(version),
    build,
    notes: [],
    url: "x",
    force,
  });
  const at = (version: string, build: number | null = null) => ({ version: v(version), build });

  it("compares a store build with the store release", () => {
    const picked = pickRelease(at("6.1.0"), rel("6.2.0"), rel("6.3.0"));
    expect(picked?.channel).toBe("store");
    expect(kindFor(at("6.1.0"), picked!.release)).toBe("force");
  });
  it("compares a build ahead of the store (a tester's) with TestFlight", () => {
    const picked = pickRelease(at("6.2.0", 12), rel("6.1.0"), rel("6.2.0", 15));
    expect(picked?.channel).toBe("beta");
    expect(kindFor(at("6.2.0", 12), picked!.release)).toBe("suggest");
    expect(kindFor(at("6.2.0", 15), picked!.release)).toBe("none");
  });
  it("asks nothing of a tester when no TestFlight release is set", () => {
    expect(pickRelease(at("6.2.0"), rel("6.1.0"), null)).toBeNull();
  });
  it("makes any older build update when the release is marked force", () => {
    expect(kindFor(at("6.2.0", 12), rel("6.2.0", 15, true))).toBe("force");
    expect(kindFor(at("6.2.0", 15), rel("6.2.0", 15, true))).toBe("none");
  });
});
