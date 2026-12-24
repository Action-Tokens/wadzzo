import { describe, expect, it } from "vitest";
import { z } from "zod";

import { cardFields, dropMadeUpFiles, keepOwnPictures, withEdits } from "../fields";

const shapeOf = (s: z.ZodType) => z.toJSONSchema(s, { unrepresentable: "any", io: "input" });

describe("the boxes on an assistant card", () => {
  const fields = cardFields(
    shapeOf(
      z.object({
        id: z.string(),
        assetId: z.number().int(),
        creatorId: z.string().optional(),
        title: z.string().max(60),
        description: z.string().max(2000),
        thumbnail: z.url(),
        priceUSD: z.number().nonnegative(),
        limit: z.number().int().positive().nullable(),
        pinned: z.boolean(),
        order: z.enum(["ORDERED", "ANY"]).default("ORDERED"),
        endDate: z.coerce.date(),
        startsAt: z.iso.datetime(),
        spots: z.array(z.object({ lat: z.number() })),
      }),
    ),
  );
  const by = (key: string) => fields.find((f) => f.key === key);

  it("never shows ids or the brand", () => {
    expect(by("id") ?? by("assetId") ?? by("creatorId")).toBeUndefined();
  });

  it("picks a box for each kind of value", () => {
    expect(by("title")).toMatchObject({
      kind: "text",
      label: "Title",
      maxLength: 60,
      required: true,
    });
    expect(by("description")).toMatchObject({ kind: "textarea" });
    expect(by("thumbnail")).toMatchObject({ kind: "picture" });
    expect(by("priceUSD")).toMatchObject({ kind: "number", label: "Price USD", min: 0 });
    expect(by("limit")).toMatchObject({ kind: "number", required: false });
    expect(by("pinned")).toMatchObject({ kind: "switch" });
    expect(by("order")).toMatchObject({
      kind: "choice",
      options: ["ORDERED", "ANY"],
      required: false,
    });
    expect(by("endDate")).toMatchObject({ kind: "datetime", label: "End date" });
    expect(by("startsAt")).toMatchObject({ kind: "datetime" });
    expect(by("spots")).toMatchObject({ kind: "summary" });
  });

  it("keeps the input's order", () => {
    expect(fields.map((f) => f.key)).toEqual([
      "title",
      "description",
      "thumbnail",
      "priceUSD",
      "limit",
      "pinned",
      "order",
      "endDate",
      "startsAt",
      "spots",
    ]);
  });

  it("has none for an input it can't read (no type, or one of several shapes)", () => {
    expect(cardFields({})).toEqual([]);
    expect(
      cardFields(shapeOf(z.union([z.object({ a: z.string() }), z.object({ b: z.number() })]))),
    ).toEqual([]);
  });
});

describe("a colour", () => {
  it("is a colour picker", () => {
    const [color] = cardFields(
      shapeOf(z.object({ color: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a colour") })),
    );
    expect(color).toMatchObject({ key: "color", kind: "color" });
  });
});

describe("uploads on the card", () => {
  const MEDIA = z.enum(["MUSIC", "VIDEO", "IMAGE", "THREE_D"]);
  const by = (fields: ReturnType<typeof cardFields>, key: string) =>
    fields.find((f) => f.key === key);

  it("an item's content takes the file its media type says", () => {
    const fields = cardFields(shapeOf(z.object({ mediaType: MEDIA, mediaUrl: z.url() })));
    expect(by(fields, "mediaUrl")).toMatchObject({ kind: "media", typeKey: "mediaType" });
  });

  it("a picture's address is an upload even when it isn't checked as a web address", () => {
    const fields = cardFields(
      shapeOf(z.object({ name: z.string(), coverUrl: z.string().nullable().optional() })),
    );
    expect(by(fields, "coverUrl")).toMatchObject({ kind: "picture", required: false });
  });

  it("a 3D model's address takes a model file", () => {
    const fields = cardFields(shapeOf(z.object({ modelUrl: z.url() })));
    expect(by(fields, "modelUrl")).toMatchObject({ kind: "media", fileType: "THREE_D" });
  });

  it("a pin's picture is an upload, but an icon's name stays text", () => {
    const fields = cardFields(
      shapeOf(z.object({ image: z.string().optional(), icon: z.string() })),
    );
    expect(by(fields, "image")).toMatchObject({ kind: "picture" });
    expect(by(fields, "icon")?.kind).not.toBe("picture");
  });

  it("leaves out a box the function ignores", () => {
    const shape = shapeOf(z.object({ name: z.string(), profileUrl: z.string().optional() }));
    expect(cardFields(shape, undefined, ["profileUrl"]).map((f) => f.key)).toEqual(["name"]);
  });

  it("a post's or bounty's files are a several-files upload", () => {
    const fields = cardFields(
      shapeOf(z.object({ medias: z.array(z.object({ url: z.string(), type: MEDIA })).optional() })),
    );
    expect(by(fields, "medias")).toMatchObject({ kind: "medias", required: false });
  });

  it("keeps only files uploaded to our storage", () => {
    const fields = cardFields(
      shapeOf(
        z.object({
          mediaType: MEDIA,
          mediaUrl: z.url(),
          medias: z.array(z.object({ url: z.string(), type: MEDIA })),
        }),
      ),
    );
    const own = (u: string) => u.startsWith("https://bucket/");
    expect(
      keepOwnPictures(
        fields,
        {
          mediaType: "IMAGE",
          mediaUrl: "https://placehold.co/1.png",
          medias: [
            { url: "https://bucket/a.png", type: "IMAGE" },
            { url: "https://example.com/b.mp4", type: "VIDEO" },
          ],
        },
        own,
      ),
    ).toEqual({ mediaType: "IMAGE", medias: [{ url: "https://bucket/a.png", type: "IMAGE" }] });
  });
});

describe("a function that takes one bare value", () => {
  it("shows one box for it, a picture box when the catalogue says so", () => {
    expect(cardFields(shapeOf(z.string()), { label: "Cover picture", picture: true })).toEqual([
      { key: "value", label: "Cover picture", kind: "picture", required: true },
    ]);
  });

  it("shows no box when the value is which thing it is (a post's id)", () => {
    expect(cardFields(shapeOf(z.number()), { label: "Post", hidden: true })).toEqual([]);
  });

  it("names it plainly when the catalogue doesn't", () => {
    expect(cardFields(shapeOf(z.number()))).toEqual([
      { key: "value", label: "Value", kind: "number", required: true },
    ]);
  });
});

describe("made-up file addresses deeper in the input", () => {
  const own = (u: string) => u.startsWith("https://bucket/");

  it("are removed at any depth, and named", () => {
    expect(
      dropMadeUpFiles(
        {
          name: "Cafe pin",
          data: { image: "https://placehold.co/1.png", url: "https://cafe.example" },
          looks: [{ iconUrl: "https://bucket/a.png" }, { coverUrl: "https://x.co/b.png" }],
        },
        own,
      ),
    ).toEqual({
      value: {
        name: "Cafe pin",
        data: { url: "https://cafe.example" },
        looks: [{ iconUrl: "https://bucket/a.png" }, {}],
      },
      dropped: ["data.image", "looks.1.coverUrl"],
    });
  });

  it("leaves names that aren't addresses (a layer's icon)", () => {
    expect(dropMadeUpFiles({ icon: "Coffee" }, own)).toEqual({
      value: { icon: "Coffee" },
      dropped: [],
    });
  });
});

describe("a text box's length", () => {
  it("says its shortest and longest", () => {
    const [code] = cardFields(shapeOf(z.object({ code: z.string().min(1).max(12) })));
    expect(code).toMatchObject({ minLength: 1, maxLength: 12 });
  });
});

describe("a file box's name", () => {
  it('leaves out "url"', () => {
    const fields = cardFields(
      shapeOf(
        z.object({
          mediaType: z.enum(["IMAGE", "VIDEO"]),
          mediaUrl: z.url(),
          coverUrl: z.url(),
          eventsUrl: z.url(),
        }),
      ),
    );
    expect(fields.map((f) => f.label)).toEqual(["Media type", "Media", "Cover", "Events url"]);
  });
});

describe("a box that may be empty but must be sent", () => {
  it("is marked, so skipping it sends empty (null)", () => {
    const fields = cardFields(
      shapeOf(
        z.object({ limit: z.number().int().positive().nullable(), note: z.string().optional() }),
      ),
    );
    expect(fields.find((f) => f.key === "limit")).toMatchObject({
      required: false,
      nullable: true,
    });
    expect(fields.find((f) => f.key === "note")?.nullable).toBeUndefined();
  });
});

describe("number boxes", () => {
  const fields = cardFields(
    shapeOf(
      z.object({
        limit: z.number().int().positive().nullable(),
        rate: z.number().positive(),
        mintNow: z.number().int().nonnegative(),
        count: z.number().int(),
      }),
    ),
  );
  const by = (k: string) => fields.find((f) => f.key === k);

  it("know whole numbers and numbers above a value", () => {
    expect(by("limit")).toMatchObject({ integer: true, min: 1 });
    expect(by("rate")).toMatchObject({ min: 0, minExclusive: true });
    expect(by("mintNow")).toMatchObject({ integer: true, min: 0 });
    expect(by("mintNow")?.minExclusive).toBeUndefined();
    expect(by("count")?.min).toBeUndefined();
  });
});

describe("the card's answers over the AI's values", () => {
  const shape = shapeOf(
    z.object({
      name: z.string(),
      description: z.string().max(10).optional(),
      bio: z.string().nullish(),
    }),
  );

  it("takes the card's answers", () => {
    expect(withEdits(shape, { name: "A", description: "AI" }, { name: "B" })).toEqual({
      name: "B",
      description: "AI",
    });
  });

  it("leaves out a box the brand emptied, or sends null where null is allowed", () => {
    expect(
      withEdits(
        shape,
        { name: "A", description: "AI", bio: "AI bio" },
        { description: null, bio: null },
      ),
    ).toEqual({ name: "A", bio: null });
  });
});
