import { describe, expect, it } from "vitest";

import {
  choiceLabel,
  ATTACHMENT_ACCEPT,
  MAX_CHOICE_BUTTONS,
  mediaEndpoint,
  mediaTypeOf,
  missingFields,
  summaryText,
} from "./action-fields";

describe("assistant card boxes in plain words", () => {
  it("shows choices as words", () => {
    expect(choiceLabel("ORDERED")).toBe("Ordered");
    expect(choiceLabel("not_for_sale")).toBe("Not for sale");
    expect(choiceLabel("public")).toBe("Public");
    expect(choiceLabel("GraduationCap")).toBe("Graduation cap");
    expect(choiceLabel("Building2")).toBe("Building 2");
    expect(choiceLabel("THREE_D")).toBe("3D model");
  });

  it("keeps buttons for a few choices; a long list is a dropdown", () => {
    expect(MAX_CHOICE_BUTTONS).toBeGreaterThanOrEqual(6);
    expect(MAX_CHOICE_BUTTONS).toBeLessThan(38);
  });

  it("sums up what can't be edited, never as raw data", () => {
    expect(summaryText([1, 2, 3])).toBe("3 items");
    expect(summaryText([1])).toBe("1 item");
    expect(summaryText({ a: 1 })).toBe("Set");
    expect(summaryText(null)).toBe("—");
    expect(summaryText("Hi")).toBe("Hi");
  });
});

describe("what a card still needs", () => {
  const fields = [
    { key: "name", label: "Name", kind: "text", required: true },
    { key: "thumbnail", label: "Thumbnail", kind: "picture", required: true },
    { key: "limit", label: "Limit", kind: "number", required: false },
    { key: "price", label: "Price", kind: "number", required: true },
    { key: "spots", label: "Spots", kind: "summary", required: true },
  ] as const;

  it("names each empty required box, never one it can't edit", () => {
    expect(missingFields([...fields], { name: " ", price: 0 })).toEqual(["Name", "Thumbnail"]);
    expect(
      missingFields([...fields], { name: "Cap", thumbnail: "https://b/c.png", price: 0 }),
    ).toEqual([]);
  });
});

describe("uploading files on a card", () => {
  it("takes the kind of file the item's media type says", () => {
    expect(mediaEndpoint("IMAGE")).toBe("imageUploader");
    expect(mediaEndpoint("VIDEO")).toBe("videoUploader");
    expect(mediaEndpoint("MUSIC")).toBe("musicUploader");
    expect(mediaEndpoint("THREE_D")).toBe("modelUploader");
    expect(mediaEndpoint(undefined)).toBe("imageUploader");
  });

  it("files an attachment as a picture, video or music; anything else isn't kept", () => {
    expect(mediaTypeOf("image/png")).toBe("IMAGE");
    expect(mediaTypeOf("video/mp4")).toBe("VIDEO");
    expect(mediaTypeOf("audio/mpeg")).toBe("MUSIC");
    expect(mediaTypeOf("application/pdf")).toBeNull();
  });

  it("the attachments box takes only files a post keeps", () => {
    const types = ATTACHMENT_ACCEPT.split(",");
    expect(types.length).toBeGreaterThan(3);
    for (const t of types) expect(mediaTypeOf(t)).not.toBeNull();
  });
});
