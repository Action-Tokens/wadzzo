import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The event search (searchEvents in src/agent/web.ts): Gemini with Google Search finds events,
// Google Maps places them. Gemini, the database and Google are stubbed.
vi.mock("../src/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../src/lib/db", () => ({ db: {} }));

/** A small box: Google placed the text exactly (a street address or a venue). */
const exact = (name: string, lat = 39.44, lng = -83.83) => ({
  name,
  lat,
  lng,
  box: { south: lat - 0.001, north: lat + 0.001, west: lng - 0.001, east: lng + 0.001 },
});
/** A town-sized box: Google only knows the town. */
const townWide = (name: string, lat = 39.44, lng = -83.83) => ({
  name,
  lat,
  lng,
  box: { south: lat - 0.05, north: lat + 0.05, west: lng - 0.05, east: lng + 0.05 },
});
const geocode = vi.fn(async (text: string) => exact(text));
const findVenue = vi.fn(async (): Promise<unknown> => null);
vi.mock("../src/agent/google", () => ({
  findPlace: vi.fn(async () => null),
  findVenue,
  geocode,
}));

let geminiReply: unknown[] = [];
const prompts: string[] = [];
const routes: unknown[] = [];
vi.mock("@wadzzo/ai", () => ({
  defaultModel: () => "gemini-test-flash",
  jobAi: (_db: unknown, _job: unknown, route: unknown) => {
    routes.push(route);
    return { run: <T>(work: (cfg: unknown) => Promise<T>) => work({ provider: "gemini" }) };
  },
  webSearchText: vi.fn(async (_cfg: unknown, prompt: string) => {
    prompts.push(prompt);
    return "Here you go:\n```json\n" + JSON.stringify(geminiReply) + "\n```";
  }),
}));

const { searchEvents, locateEvent, eventTitleKey } = await import("../src/agent/web");

const NOW = new Date("2026-12-10T15:00:00Z");
const WHO = { creatorId: "brand_1", platformId: "clintoncounty", jobId: "job_1" };
const ADDRESS = "268 N South St, Wilmington, OH";

describe("event search", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    geocode.mockImplementation(async (text: string) => exact(text));
    findVenue.mockResolvedValue(null);
    prompts.length = 0;
    routes.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("asks Gemini on the platform's key, for the brand", async () => {
    geminiReply = [];
    await searchEvents("farmers markets", "Wilmington, OH", 10, WHO);
    expect(routes[0]).toMatchObject({
      source: "platform",
      provider: "gemini",
      model: "gemini-test-flash",
      creatorId: "brand_1",
    });
    expect(prompts[0]).toContain('"farmers markets" in Wilmington, OH');
    expect(prompts[0]).toContain("Today is 2026-12-10");
  });

  it("keeps upcoming events with real dates, each once", async () => {
    geminiReply = [
      {
        title: "The 2026 Holiday Market",
        startDate: "2026-12-13",
        endDate: "2026-12-13",
        address: ADDRESS,
      },
      { title: "Holiday Market", startDate: "2026-12-13", endDate: "2026-12-13", address: ADDRESS },
      { title: "Ongoing lights", startDate: "2026-11-27", endDate: "2026-12-31", address: ADDRESS },
      { title: "Past fair", startDate: "2026-11-01", endDate: "2026-11-02", address: ADDRESS },
      { title: "No dates", startDate: "soon", endDate: "later", address: ADDRESS },
      { title: "Backwards", startDate: "2026-12-20", endDate: "2026-12-19", address: ADDRESS },
    ];
    const found = await searchEvents("events", "Wilmington, OH", 15, WHO);
    expect(found.map((f) => f.title)).toEqual(["The 2026 Holiday Market", "Ongoing lights"]);
  });

  it("places events with Google, never with coordinates the model wrote", async () => {
    geminiReply = [
      {
        title: "Story Hour",
        startDate: "2026-12-15",
        endDate: "2026-12-15",
        address: ADDRESS,
        lat: 1,
        lng: 1,
      },
    ];
    const [found] = await searchEvents("events", "Wilmington, OH", 15, WHO);
    expect(found).toMatchObject({ lat: 39.44, lng: -83.83, kind: "event" });
  });

  it("drops Google's short-lived redirect links, keeps the event's own page", async () => {
    geminiReply = [
      {
        title: "A",
        startDate: "2026-12-15",
        endDate: "2026-12-15",
        address: ADDRESS,
        url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc",
      },
      {
        title: "B",
        startDate: "2026-12-16",
        endDate: "2026-12-16",
        address: ADDRESS,
        url: "https://town.example/b",
      },
    ];
    const found = await searchEvents("events", "Wilmington, OH", 15, WHO);
    expect(found.map((f) => f.url)).toEqual([undefined, "https://town.example/b"]);
  });

  it("returns nothing when Gemini's answer isn't a list", async () => {
    geminiReply = [];
    expect(await searchEvents("events", "Nowhere", 15, WHO)).toEqual([]);
  });

  it("simplifies titles for matching", () => {
    expect(eventTitleKey("The 2026 Summer Jazz Fest!")).toBe("summer jazz fest");
    expect(eventTitleKey("42nd Annual Corn Festival")).toBe("corn festival");
  });
});

describe("where an event's pin goes", () => {
  beforeEach(() => {
    geocode.mockReset();
    findVenue.mockReset();
    geocode.mockImplementation(async (text: string) => exact(text));
    findVenue.mockResolvedValue(null);
  });

  it("uses the street address when Google places it exactly (no venue lookup)", async () => {
    const spot = await locateEvent({
      title: "Show",
      venueName: "Murphy Theatre",
      address: ADDRESS,
    });
    expect(spot).toMatchObject({ lat: 39.44, lng: -83.83 });
    expect(findVenue).not.toHaveBeenCalled();
  });

  it("looks the venue up by name when the address only finds the town", async () => {
    geocode.mockImplementation(async (text: string) => townWide(text));
    findVenue.mockResolvedValue({ id: "gp_fair", title: "Fairgrounds", lat: 39.45, lng: -83.82 });
    expect(
      await locateEvent({
        title: "Fair",
        venueName: "Clinton County Fairgrounds",
        address: "Wilmington, OH",
        city: "Wilmington, OH",
      }),
    ).toMatchObject({ lat: 39.45, lng: -83.82, gPlaceId: "gp_fair" });
  });

  it("refuses a venue of the same name in another town", async () => {
    geocode.mockImplementation(async (text: string) => townWide(text));
    findVenue.mockResolvedValue({ id: "gp_far", title: "Fairgrounds", lat: 41.5, lng: -81.7 });
    expect(
      await locateEvent({
        title: "Fair",
        venueName: "County Fairgrounds",
        address: "Wilmington, OH",
      }),
    ).toBeNull();
  });

  it("never pins at a town's centre", async () => {
    geocode.mockImplementation(async (text: string) => townWide(text));
    expect(
      await locateEvent({ title: "Something", city: "Wilmington, OH", address: "Wilmington, OH" }),
    ).toBeNull();
  });
});
