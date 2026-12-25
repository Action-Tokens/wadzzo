import { beforeEach, describe, expect, it } from "vitest";

import { huntPicture, submitProblems } from "@wadzzo/schemas/hunt";
import { pictureKey } from "@wadzzo/geo/hunt-paper";
import { DEFAULT_PIN_LOOK } from "@wadzzo/schemas/pin-look";

import {
  addDrawing,
  addSpot,
  bendLine,
  moveSpot,
  newDraft,
  placeSpot,
  removeDrawing,
  removeSpot,
  straighten,
  toDraft,
  toInput,
  useHuntMaker,
  type HuntDraft,
} from "./maker-store";

const at = (n: number) => ({ lat: 10 + n / 1000, lng: 20 + n / 1000 });
/** Four spots (spot 1 is the start), every line between them bent. */
const drawn = (): HuntDraft => {
  let d = newDraft();
  for (const n of [0, 1, 2, 3]) d = addSpot(d, at(n));
  for (const i of [1, 2, 3]) d = bendLine(d, i, { lat: 11, lng: 21 });
  return d;
};
const bent = (d: HuntDraft) => d.bends.map(([x, y]) => x !== 0 || y !== 0);

describe("map maker changes", () => {
  it("lets any number of fans play until the brand sets a limit", () => {
    expect(newDraft().maxPlayers).toBeNull();
    expect(toInput({ ...newDraft(), maxPlayers: 12 }, {}).maxPlayers).toBe(12);
  });

  it("adds each new spot as the end, joined by a straight line", () => {
    const d = addSpot(drawn(), at(4));
    expect(d.spots).toHaveLength(5);
    expect(d.spots[4]).toMatchObject(at(4));
    expect(bent(d)).toEqual([false, true, true, true, false]);
  });

  it("starts at spot 1: no extra start point, nothing to bend before spot 1", () => {
    const d = drawn();
    expect(toInput(d, {}).map.start).toEqual(at(0));
    expect(bendLine(d, 0, { lat: 11, lng: 21 })).toBe(d);
    expect(toInput(newDraft(), {}).map.start).toBeNull();
  });

  it("drops an old hunt's separate start when it opens: spot 1 is the start", () => {
    const input = toInput(drawn(), {});
    const old = {
      ...input,
      map: { ...input.map, start: at(9), bends: [[1, 1], ...input.map.bends.slice(1)] },
      spots: input.spots.map((s, i) => ({ ...s, id: `p${i}`, image: null, clue: null, position: i + 1 })),
      coverImage: null,
      description: null,
      mapImage: null,
      reward: null,
      maxPlayers: null,
    };
    const again = toInput(toDraft(old as never), {});
    expect(again.map.start).toEqual(at(0));
    expect(again.map.bends[0]).toEqual([0, 0]);
  });

  it("gives a new spot the look of the one before it", () => {
    const d = drawn();
    d.spots[3]!.look = { ...DEFAULT_PIN_LOOK, shape: "star" };
    expect(addSpot(d, at(4)).spots[4]!.look.shape).toBe("star");
  });

  it("stops at 25 spots", () => {
    let d = newDraft();
    for (let n = 1; n <= 30; n++) d = addSpot(d, at(n));
    expect(d.spots).toHaveLength(25);
    expect(d.bends).toHaveLength(25);
  });

  it("bends a line so its middle is where it was dragged", () => {
    const d = bendLine(drawn(), 2, { lat: 10.01, lng: 20.02 });
    expect(d.bends[2]![0]).toBeCloseTo(20.02 - 20.0015);
    expect(d.bends[2]![1]).toBeCloseTo(10.01 - 10.0015);
    expect(bent(straighten(d, 2))).toEqual([false, true, false, true]);
  });

  it("straightens the joined line when a spot goes, and leaves the rest", () => {
    expect(bent(removeSpot(drawn(), 2))).toEqual([false, true, false]);
    // Removing spot 1: spot 2 becomes the start, so nothing comes before it.
    expect(bent(removeSpot(drawn(), 0))).toEqual([false, true, true]);
    // Removing the end removes only its own line.
    expect(bent(removeSpot(drawn(), 3))).toEqual([false, true, true]);
  });

  it("reorders spots and straightens only the lines that now join others", () => {
    const d = drawn();
    const moved = moveSpot(d, 1, 0);
    expect(moved.spots.map((s) => s.key)).toEqual(
      [d.spots[1], d.spots[0], d.spots[2], d.spots[3]].map((s) => s!.key),
    );
    expect(bent(moved)).toEqual([false, false, false, true]);
    const five = bendLine(addSpot(d, at(4)), 4, { lat: 11, lng: 21 });
    expect(bent(moveSpot(five, 3, 4))).toEqual([false, true, true, false, false]);
    expect(moveSpot(d, 0, -1)).toBe(d);
  });

  it("adds and removes drawings", () => {
    const d = addDrawing(drawn(), "ship", at(5));
    expect(d.drawings).toEqual([{ kind: "ship", at: at(5) }]);
    expect(removeDrawing(d, 0).drawings).toEqual([]);
  });
});

describe("saving", () => {
  it("names spots by their place until the brand does", () => {
    const d = drawn();
    d.spots[1]!.title = " Old mill ";
    expect(toInput(d, {}).spots.map((s) => s.title)).toEqual(["Spot 1", "Old mill", "Spot 3", "Spot 4"]);
  });

  it("keeps the made map only while it still shows the hunt", () => {
    const d: HuntDraft = {
      ...drawn(),
      title: "Harbour",
      coverImage: "https://x/c.jpg",
      endDate: new Date(Date.now() + 1e9),
    };
    d.spots.forEach((s) => (s.clue = "Look"));
    d.mapImage = "https://x/m.jpg";
    d.pictureOf = pictureKey(huntPicture(toInput(d, {}))!);
    expect(submitProblems(toInput(d, {}))).toEqual([]);
    expect(submitProblems(toInput({ ...d, title: "Harbor" }, {}))).toHaveLength(1);
  });

  it("opens a saved hunt as it was", () => {
    const d = drawn();
    const input = toInput({ ...d, title: "Harbour" }, {});
    const view = {
      ...input,
      coverImage: null,
      description: null,
      mapImage: null,
      spots: input.spots.map((s, i) => ({
        ...s,
        id: `p${i}`,
        image: null,
        clue: null,
        position: i + 1,
      })),
      reward: null,
      maxPlayers: null,
    };
    const again = toInput(toDraft(view as never), {});
    expect(again.spots.map((s) => s.id)).toEqual(["p0", "p1", "p2", "p3"]);
    expect(again.map).toEqual(input.map);
    expect(again.maxPlayers).toBeNull();
    expect(toInput(toDraft({ ...view, maxPlayers: 30 } as never), {}).maxPlayers).toBe(30);
    // "Spot 2" was a stand-in name: moved first, it becomes "Spot 1".
    expect(toInput(moveSpot(toDraft(view as never), 1, 0), {}).spots[0]!.title).toBe("Spot 1");
  });
});

describe("useHuntMaker", () => {
  const store = () => useHuntMaker.getState();
  beforeEach(() => store().open(drawn(), { status: "DRAFT" }));

  it("undoes and redoes map changes, and keeps words typed in between", () => {
    const { key } = store().draft.spots[0]!;
    store().change((d) => addSpot(d, at(4)));
    store().editSpot(key, { clue: "By the door" });
    store().undo();
    expect(store().draft.spots).toHaveLength(4);
    expect(store().draft.spots[0]!.clue).toBe("By the door");
    store().redo();
    expect(store().draft.spots).toHaveLength(5);
    expect(store().draft.spots[0]!.clue).toBe("By the door");
  });

  it("makes one drag one undo step", () => {
    store().startDrag();
    store().drag((d) => placeSpot(d, 0, at(5)));
    store().drag((d) => placeSpot(d, 0, at(6)));
    store().undo();
    expect(store().draft.spots[0]).toMatchObject(at(0));
    expect(store().past).toHaveLength(0);
  });

  it("knows when there is something to save", () => {
    expect(store().clean).toBe(true);
    store().edit({ title: "New" });
    expect(store().clean).toBe(false);
    const sent = store().draft;
    store().saved(sent, {
      id: "h1",
      status: "DRAFT",
      updatedAt: new Date(0),
      spotIds: ["a", "b", "c", "d"],
    });
    expect(store().clean).toBe(true);
    expect(store().draft.spots.map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
    expect(store().meta.id).toBe("h1");
  });

  it("keeps what was typed while a save was on its way", () => {
    const sent = store().draft;
    store().edit({ description: "Typed meanwhile" });
    store().saved(sent, {
      id: "h1",
      status: "DRAFT",
      updatedAt: new Date(0),
      spotIds: ["a", "b", "c", "d"],
    });
    expect(store().draft.description).toBe("Typed meanwhile");
    expect(store().clean).toBe(false);
    expect(store().draft.spots[2]!.id).toBe("c");
  });
});
