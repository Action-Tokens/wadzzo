import type { CardField } from "@wadzzo/agent-contract";

/**
 * The boxes an assistant card shows for a catalogue function (docs/assistant), from its input's
 * JSON Schema: ids and the brand are hidden; a web address named like a picture is an upload;
 * long text, numbers, yes/no, choices and dates get their own box; lists and nested values are
 * shown, not edited. In the input's order.
 */

type Schema = {
  type?: string | string[];
  format?: string;
  pattern?: string;
  enum?: unknown[];
  anyOf?: Schema[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
  default?: unknown;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
};

const HIDDEN = /^(id|creatorId|platformId|userId)$|Id$/;
const PICTURE = /(image|thumbnail|cover|logo|picture|avatar|photo|banner|icon)(url)?$/i;
/** A file of any kind (an item's content): its type is in the box named like it, "…Type". */
const MEDIA = /^media(url)?$/i;
/** A 3D model file. */
const MODEL = /^model(url)?$/i;
/** Named as a picture even without "url" ("image"); never "icon", which is often a name. */
const PICTURE_NAME = /(image|thumbnail|cover|photo|picture)$/i;
const DATE = /([dD]ate|At)$/;
/** A "#rrggbb" rule, like the forms' colour fields. */
const COLOR = /#.*\{6\}/;
/** A function that takes one bare value (not named fields): its one box has this key. */
export const VALUE_KEY = "value";
const BARE = new Set(["string", "number", "integer", "boolean"]);
/** How a card names a bare value; from the catalogue entry. */
export type BareValue = {
  label: string;
  picture?: boolean;
  /** Which thing it is (a post's id): no box. */
  hidden?: boolean;
};

/** True when the input is one bare value (a number, some text), not named fields. */
export function isBare(shape: object): boolean {
  const { type } = shape as Schema;
  return typeof type === "string" && BARE.has(type);
}

/** Longer than this: a long-text box. */
const LONG_TEXT = 300;
/** zod's stand-in for "no limit" on whole numbers. */
const UNBOUNDED = Number.MAX_SAFE_INTEGER;

/** "priceUSD" → "Price USD", "endDate" → "End date". */
export function fieldLabel(key: string): string {
  const words = key
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(" ")
    .filter(Boolean)
    .map((w) => (w.length > 1 && w === w.toUpperCase() ? w : w.toLowerCase()));
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The schema without its "or null" part, and whether null was allowed. */
function unwrap(s: Schema): { s: Schema; nullable: boolean } {
  // "Text or null" written as a list of types.
  if (Array.isArray(s.type) && s.type.includes("null")) {
    const rest = s.type.filter((t) => t !== "null");
    return { s: { ...s, type: rest.length === 1 ? rest[0] : rest }, nullable: true };
  }
  const options = s.anyOf ?? [];
  const nonNull = options.filter((o) => o.type !== "null");
  if (options.length && nonNull.length === 1)
    return { s: { ...nonNull[0], default: s.default }, nullable: nonNull.length < options.length };
  return { s, nullable: false };
}

function fieldFor(key: string, raw: Schema, inRequired: boolean): CardField | null {
  if (HIDDEN.test(key)) return null;
  const { s, nullable } = unwrap(raw);
  const required = inRequired && !nullable && s.default === undefined;
  // Must be sent even when empty: skipping it sends null ("no limit").
  const base = {
    key,
    label: fieldLabel(key),
    required,
    ...(inRequired && nullable && { nullable: true }),
  };
  // A file box is named for the file, not its address: "Media", not "Media url".
  const file = { ...base, label: fieldLabel(key.replace(/(?<=.)url$/i, "")) };
  const type = Array.isArray(s.type) ? s.type.find((t) => t !== "null") : s.type;

  if (s.enum?.every((v) => typeof v === "string"))
    return { ...base, kind: "choice", options: s.enum as string[] };
  if (type === "boolean") return { ...base, kind: "switch" };
  if (type === "number" || type === "integer") {
    const integer = type === "integer";
    // "Above 0": a whole number starts at 1; any other number must be more than it.
    const above = s.minimum === undefined ? s.exclusiveMinimum : undefined;
    const min =
      above !== undefined
        ? integer
          ? above + 1
          : above
        : s.minimum !== undefined && s.minimum > -UNBOUNDED
          ? s.minimum
          : undefined;
    return {
      ...base,
      kind: "number",
      ...(integer && { integer: true }),
      ...(min !== undefined && { min }),
      ...(above !== undefined && !integer && { minExclusive: true }),
      ...(s.maximum !== undefined && s.maximum < UNBOUNDED && { max: s.maximum }),
    };
  }
  if (type === "string") {
    if (s.format === "date-time" || s.format === "date") return { ...base, kind: "datetime" };
    // A web address, or text named like one ("coverUrl").
    const address = s.format === "uri" || /url$/i.test(key);
    if (address && MEDIA.test(key)) return { ...file, kind: "media" };
    if (address && MODEL.test(key)) return { ...file, kind: "media", fileType: "THREE_D" };
    if ((address && PICTURE.test(key)) || PICTURE_NAME.test(key))
      return { ...file, kind: "picture" };
    if (s.pattern && COLOR.test(s.pattern)) return { ...base, kind: "color" };
    const long = s.maxLength === undefined || s.maxLength > LONG_TEXT;
    return {
      ...base,
      kind: long ? "textarea" : "text",
      ...(s.minLength !== undefined && s.minLength > 0 && { minLength: s.minLength }),
      ...(s.maxLength !== undefined && { maxLength: s.maxLength }),
    };
  }
  // Attachments: a list of { url, type }.
  const item = s.items?.properties;
  if (type === "array" && item?.url && item.type) return { ...base, kind: "medias" };
  // zod can't describe a coerced date: it comes out empty.
  if (type === undefined && !s.anyOf && DATE.test(key)) return { ...base, kind: "datetime" };
  return { ...base, kind: "summary" };
}

/** The card's boxes; `skip`: keys the function ignores, never shown. */
export function cardFields(shape: object, bare?: BareValue, skip: string[] = []): CardField[] {
  const s = shape as Schema;
  if (isBare(s)) {
    if (bare?.hidden) return [];
    const f = fieldFor(VALUE_KEY, s, true)!;
    const label = bare?.label ?? "Value";
    return [
      bare?.picture ? { key: VALUE_KEY, label, kind: "picture", required: true } : { ...f, label },
    ];
  }
  if (s.type !== "object" || !s.properties) return [];
  const required = new Set(s.required ?? []);
  const props = s.properties;
  return Object.entries(props).flatMap(([key, value]) => {
    if (skip.includes(key)) return [];
    const f = fieldFor(key, value, required.has(key));
    if (!f) return [];
    const typeKey = key.replace(/url$/i, "Type");
    return f.kind === "media" && props[typeKey] ? [{ ...f, typeKey }] : [f];
  });
}

/** What a picture box is checked with before the person has uploaded one (never saved). */
const PICTURE_STAND_IN = "https://example.com/picture.png";

/**
 * The AI's input without pictures it made up: a picture box keeps only an upload to our own
 * storage; anything else is left for the person to upload on the card.
 */
export function keepOwnPictures(
  fields: CardField[],
  input: unknown,
  isOwn: (url: string) => boolean,
): unknown {
  const pictures = fields
    .filter((f) => f.kind === "picture" || f.kind === "media")
    .map((f) => f.key);
  const lists = fields.filter((f) => f.kind === "medias").map((f) => f.key);
  const ours = (v: unknown) => typeof v === "string" && isOwn(v);
  if (pictures.includes(VALUE_KEY) && !isPlainObject(input)) return ours(input) ? input : undefined;
  if (!isPlainObject(input)) return input;
  return Object.fromEntries(
    Object.entries(input)
      .filter(([k, v]) => !pictures.includes(k) || ours(v))
      .map(([k, v]) =>
        lists.includes(k) && Array.isArray(v)
          ? [k, v.filter((m) => isPlainObject(m) && ours(m.url))]
          : [k, v],
      ),
  );
}

/** The input with empty picture boxes filled in, to check everything else before the upload. */
export function withPictureStandIns(fields: CardField[], input: unknown): unknown {
  const pictures = fields
    .filter((f) => (f.kind === "picture" || f.kind === "media") && f.required)
    .map((f) => f.key);
  if (pictures.includes(VALUE_KEY) && !isPlainObject(input)) return input ?? PICTURE_STAND_IN;
  if (!isPlainObject(input)) return input;
  const empty = (v: unknown) => v === undefined || v === null || v === "";
  return {
    ...input,
    ...Object.fromEntries(
      pictures.filter((k) => empty(input[k])).map((k) => [k, PICTURE_STAND_IN]),
    ),
  };
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A key whose text, when a web address, is a file (a picture, media or a 3D model). */
const FILE_KEY =
  /(image|thumbnail|cover|logo|picture|avatar|photo|banner|icon|media|model)(url)?$/i;

/**
 * Removes every web address under a file-named key, at any depth, that isn't in our storage:
 * the AI never picks a picture (boxes the card can't show, like a template's `data`, included).
 * Returns the cleaned value and where each removed address was.
 */
export function dropMadeUpFiles(
  value: unknown,
  isOwn: (url: string) => boolean,
  path = "",
): { value: unknown; dropped: string[] } {
  const at = (k: string | number) => (path ? `${path}.${k}` : String(k));
  if (Array.isArray(value)) {
    const parts = value.map((v, i) => dropMadeUpFiles(v, isOwn, at(i)));
    return { value: parts.map((p) => p.value), dropped: parts.flatMap((p) => p.dropped) };
  }
  if (!isPlainObject(value)) return { value, dropped: [] };
  const dropped: string[] = [];
  const kept: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" && FILE_KEY.test(k) && /^https?:/i.test(v) && !isOwn(v)) {
      dropped.push(at(k));
      continue;
    }
    const inner = dropMadeUpFiles(v, isOwn, at(k));
    dropped.push(...inner.dropped);
    kept[k] = inner.value;
  }
  return { value: kept, dropped };
}

/**
 * A change's input on confirm: the AI's values with the card's answers over them
 * (docs/assistant, "Guided questions"). A box the brand emptied comes as null: it stays null
 * where the function takes null ("no limit", "no bio"), and is left out where it doesn't.
 */
export function withEdits(
  shape: object,
  proposed: unknown,
  edits: Record<string, unknown>,
): Record<string, unknown> {
  const props = (shape as Schema).properties ?? {};
  const out: Record<string, unknown> = {
    ...(proposed && typeof proposed === "object" ? (proposed as Record<string, unknown>) : {}),
    ...edits,
  };
  for (const [k, v] of Object.entries(edits))
    if (v === null && !(props[k] && unwrap(props[k]).nullable)) delete out[k];
  return out;
}
