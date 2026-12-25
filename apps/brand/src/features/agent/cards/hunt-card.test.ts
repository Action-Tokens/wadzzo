import { describe, expect, it } from "vitest";

import type { HuntDraft } from "@wadzzo/agent-contract";
import { pictureKey } from "@wadzzo/geo/hunt-paper";
import { huntPicture, plainHuntMap } from "@wadzzo/schemas/hunt";

import {
  huntCardMissing,
  huntCardPicture,
  huntCardStart,
  huntMarkers,
  localDay,
  renamedHuntPicture,
} from "./hunt-card";

const hunt: HuntDraft = {
  title: "Duck hunt",
  start: { lat: 23.8, lng: 90.4 },
  spots: [
    { lat: 23.81, lng: 90.41, title: "The gate", clue: "Where you came in" },
    { lat: 23.82, lng: 90.42, title: "The pond", clue: "Ducks live here" },
  ],
  order: "ORDERED",
  startDate: "2026-12-23T00:00:00.000Z",
  endDate: "2027-01-22T00:00:00.000Z",
};

describe("the hunt card in the chat", () => {
  it("starts from the AI's name and clues, with no cover yet", () => {
    expect(huntCardStart(hunt)).toEqual({
      title: "Duck hunt",
      spots: [
        { title: "The gate", clue: "Where you came in" },
        { title: "The pond", clue: "Ducks live here" },
      ],
      coverImage: null,
      reward: null,
      maxPlayers: null,
    });
  });

  it("says what is missing before it can be created", () => {
    const d = huntCardStart(hunt);
    expect(huntCardMissing(d)).toEqual(["Add a cover picture"]);
    expect(
      huntCardMissing({
        title: "A name far too long for the map",
        spots: [d.spots[0]!, { title: "x", clue: " " }],
        coverImage: "https://bucket/c.jpg",
        reward: null,
        maxPlayers: null,
      }),
    ).toEqual(["Keep the title to 22 characters", "Write a clue for spot 2"]);
    expect(huntCardMissing({ ...d, title: " ", coverImage: "https://bucket/c.jpg" })).toEqual([
      "Give the hunt a title",
    ]);
  });

  it("waits for the reward item once a store item is chosen", () => {
    const d = { ...huntCardStart(hunt), coverImage: "https://bucket/c.jpg" };
    expect(huntCardMissing({ ...d, reward: { assetId: null, limit: 100 } })).toEqual([
      "Pick the reward item",
    ]);
    expect(huntCardMissing({ ...d, reward: { assetId: 7, limit: 100 } })).toEqual([]);
  });

  it("draws the same paper map the server checks, with the name as saved", () => {
    const picture = huntCardPicture(hunt, { ...huntCardStart(hunt), title: " Ducks " });
    // Spot 1 is the start: the AI's own start point (if it sent one) isn't used.
    const asSaved = huntPicture({
      title: "Ducks",
      spots: hunt.spots,
      map: plainHuntMap(hunt.spots[0]!, 2),
    })!;
    expect(pictureKey(picture)).toBe(pictureKey(asSaved));
  });
});

describe("a hunt renamed from the chat", () => {
  const saved = {
    spots: hunt.spots.map(({ lat, lng }) => ({ lat, lng })),
    map: {
      ...plainHuntMap(hunt.start, 2),
      bends: [[0.1, 0] as [number, number], [0, 0] as [number, number]],
    },
  };

  it("draws its own map again, bends and all, with the new name as saved", () => {
    const picture = renamedHuntPicture(saved, " Swan hunt ")!;
    expect(pictureKey(picture)).toBe(
      pictureKey(huntPicture({ title: "Swan hunt", spots: saved.spots, map: saved.map })!),
    );
  });

  it("has none for a hunt whose map was never started", () => {
    expect(renamedHuntPicture({ ...saved, map: null }, "Swan hunt")).toBeNull();
  });
});

describe("the day a hunt ends, on the card", () => {
  it("is the brand's own day, early or late in it", () => {
    expect(localDay(new Date(2027, 1, 1, 0, 30).toISOString())).toBe("2027-02-01");
    expect(localDay(new Date(2027, 1, 1, 23, 30).toISOString())).toBe("2027-02-01");
    expect(localDay(undefined)).toBe("");
  });
});

describe("the hunt card on the map", () => {
  it("puts only the spots on the map, in order: spot 1 is the start, no extra point", () => {
    expect(huntMarkers(hunt)).toEqual([
      {
        id: "hunt-spot-1",
        lat: 23.81,
        lng: 90.41,
        title: "1. The gate, the start",
        kind: "pin",
        piece: { index: 0, count: 2, end: false },
      },
      {
        id: "hunt-spot-2",
        lat: 23.82,
        lng: 90.42,
        title: "2. The pond, the end",
        kind: "pin",
        piece: { index: 1, count: 2, end: true },
      },
    ]);
  });
});
