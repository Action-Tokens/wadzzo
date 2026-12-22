/**
 * Where a style error is in the style's JSON text (pretty-printed with 2 spaces), for the JSON
 * editor's error markers. Lines are 1-based.
 */

/**
 * The offset of the first JSON syntax error in `text`, or -1 when it parses (browsers' messages
 * don't all say where).
 */
/** Where parsing stopped: thrown inside jsonErrorOffset and caught there. */
class JsonStop extends Error {
  constructor(readonly at: number) {
    super("JSON syntax error");
  }
}

export function jsonErrorOffset(text: string): number {
  let i = 0;
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i]!)) i++;
  };
  const fail = (): never => {
    throw new JsonStop(i);
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      ws();
      if (text[i] === "}") return void i++;
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        string();
        ws();
        if (text[i] !== ":") fail();
        i++;
        value();
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "}") return void i++;
        else fail();
      }
    }
    if (c === "[") {
      i++;
      ws();
      if (text[i] === "]") return void i++;
      for (;;) {
        value();
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "]") return void i++;
        else fail();
      }
    }
    if (c === '"') return string();
    const lit = /^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)/.exec(text.slice(i));
    if (!lit) fail();
    i += lit![0].length;
  };
  const string = () => {
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === "\\") i++;
      else if (text[i] === "\n") fail();
      i++;
    }
    if (text[i] !== '"') fail();
    i++;
  };
  try {
    value();
    ws();
    return i < text.length ? i : -1;
  } catch (e) {
    return e instanceof JsonStop ? e.at : 0;
  }
}

/** The 1-based line of the first JSON syntax error, or null when the text parses. */
export function parseErrorLine(text: string): number | null {
  const at = jsonErrorOffset(text);
  return at < 0 ? null : text.slice(0, at).split("\n").length;
}

/**
 * The line a spec error's path points at ("layers[3].paint.fill-color"): the deepest part of the
 * path found, searching forward from its parent. Falls back to line 1.
 */
export function pathLine(text: string, path: string): number {
  const lines = text.split("\n");
  const parts = path.match(/[^.[\]]+|\[\d+\]/g) ?? [];
  let from = 0;
  let found = 0;
  let depth = 1;
  for (const part of parts) {
    const index = /^\[(\d+)\]$/.exec(part);
    if (index) {
      // The n-th item of the array that starts at `found`: count lines opening at the next depth.
      const want = Number(index[1]);
      const indent = " ".repeat(2 * depth);
      let n = -1;
      let at = -1;
      for (let i = found + 1; i < lines.length; i++) {
        const line = lines[i]!;
        if (!line.startsWith(indent)) break;
        if (line.length > indent.length && line[indent.length] !== " " && !/^\s*[\]}]/.test(line)) {
          n++;
          if (n === want) {
            at = i;
            break;
          }
        }
      }
      if (at < 0) break;
      found = at;
      from = at;
      depth++;
      continue;
    }
    const key = `"${part}":`;
    const at = lines.findIndex((l, i) => i >= from && l.trimStart().startsWith(key));
    if (at < 0) break;
    found = at;
    from = at;
    depth = (lines[at]!.length - lines[at]!.trimStart().length) / 2 + 1;
  }
  return found + 1;
}
