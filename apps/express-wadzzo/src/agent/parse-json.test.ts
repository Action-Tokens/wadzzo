import { describe, expect, it } from "vitest";

// web.ts opens the database client on import; this test never queries it.
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:1/test";
const { parseJsonLoose } = await import("./web");

describe("parseJsonLoose", () => {
  it("reads JSON in fences and prose", () => {
    expect(parseJsonLoose<number[]>("Sure!\n```json\n[1,2,3]\n```")).toEqual([1, 2, 3]);
    expect(parseJsonLoose("no json here")).toBeNull();
  });

  it("ignores a web search's sources after the list", () => {
    expect(
      parseJsonLoose<{ a: number }[]>(
        '[{"a":1}]\n\nSources: ([site.com](https://site.com/x?q=[1]))',
      ),
    ).toEqual([{ a: 1 }]);
  });

  it("doesn't count brackets inside strings", () => {
    expect(parseJsonLoose<{ t: string }[]>('[{"t":"Live ] at [the] park \\" }"}]')).toEqual([
      { t: 'Live ] at [the] park " }' },
    ]);
  });

  it("keeps the whole items of a reply cut off part way", () => {
    expect(
      parseJsonLoose<{ a: number }[]>('```json\n[{"a":1},{"a":2,"b":[3]},{"a":3,"title":"Cut'),
    ).toEqual([{ a: 1 }, { a: 2, b: [3] }]);
    expect(parseJsonLoose('[{"a":1')).toBeNull();
  });
});
