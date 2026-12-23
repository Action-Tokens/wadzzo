import { describe, expect, it } from "vitest";

import type { HuntDraft } from "@wadzzo/agent-contract";
import { pictureKey } from "@wadzzo/geo/hunt-paper";
import { huntPicture, plainHuntMap } from "@wadzzo/schemas/hunt";

import { huntCardMissing, huntCardPicture, huntCardStart } from "./hunt-card";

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
      }),
    ).toEqual(["Keep the name to 22 characters", "Write a clue for spot 2"]);
    expect(huntCardMissing({ ...d, title: " ", coverImage: "https://bucket/c.jpg" })).toEqual([
      "Give the hunt a name",
    ]);
  });

  it("draws the same paper map the server checks, with the name as saved", () => {
    const picture = huntCardPicture(hunt, { ...huntCardStart(hunt), title: " Ducks " });
    const asSaved = huntPicture({
      title: "Ducks",
      spots: hunt.spots,
      map: plainHuntMap(hunt.start, 2),
    })!;
    expect(pictureKey(picture)).toBe(pictureKey(asSaved));
  });
});
