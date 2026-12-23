import { describe, expect, it } from "vitest";

import { hideFanIdentity, trimLists } from "../privacy";

const KEY = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";

describe("what the AI may see of fans", () => {
  it("drops fans' names and emails, keeps the counts", () => {
    expect(hideFanIdentity({ users: [{ name: "Ann", email: "a@b.co", collected: 3 }] })).toEqual({
      users: [{ collected: 3 }],
    });
  });

  it("masks wallet keys and emails inside text", () => {
    expect(hideFanIdentity(`pay ${KEY} now`)).toBe("pay [hidden] now");
    expect(hideFanIdentity("mail me at x@y.org")).toBe("mail me at [hidden]");
  });

  it("walks nested lists and objects", () => {
    expect(hideFanIdentity({ a: [{ b: { wallet: KEY, userName: "z", n: 1 } }] })).toEqual({
      a: [{ b: { n: 1 } }],
    });
  });

  it("keeps the names of places, items and the brand's own things", () => {
    expect(hideFanIdentity({ name: "Park", address: "1 Main St", lat: 1, lng: 2 })).toEqual({
      name: "Park",
      address: "1 Main St",
      lat: 1,
      lng: 2,
    });
    expect(hideFanIdentity({ name: "Gold", code: "GOLD" })).toEqual({ name: "Gold", code: "GOLD" });
    expect(hideFanIdentity({ name: "Food stalls", title: "x" })).toEqual({
      name: "Food stalls",
      title: "x",
    });
  });

  it("keeps the names of the brand's own things", () => {
    expect(hideFanIdentity({ id: "l1", name: "Food stalls", icon: "food", color: "#000" })).toEqual(
      {
        id: "l1",
        name: "Food stalls",
        icon: "food",
        color: "#000",
      },
    );
  });

  it("drops a name under a fan-like key, even with nothing else beside it", () => {
    expect(
      hideFanIdentity({ consumer: { id: "u1", name: "Ann" }, collectors: [{ name: "Bo" }] }),
    ).toEqual({
      consumer: { id: "u1" },
      collectors: [{}],
    });
  });

  it("drops a name beside a user's picture or id", () => {
    expect(hideFanIdentity({ name: "Ann", image: "x.png", collected: 2 })).toEqual({
      image: "x.png",
      collected: 2,
    });
    expect(hideFanIdentity({ name: "Ann", userId: "u1" })).toEqual({ userId: "u1" });
  });

  it("leaves numbers, true/false and empty values alone", () => {
    expect(hideFanIdentity({ a: 1, b: false, c: null })).toEqual({ a: 1, b: false, c: null });
  });
});

describe("long lists", () => {
  it("keep the first fifty and say how many more", () => {
    const out = trimLists(Array(60).fill(1)) as unknown[];
    expect(out).toHaveLength(51);
    expect(out[50]).toEqual({ more: 10 });
  });

  it("are trimmed inside objects too", () => {
    const out = trimLists({ items: Array(3).fill(0) }, 2) as { items: unknown[] };
    expect(out.items).toEqual([0, 0, { more: 1 }]);
  });
});
