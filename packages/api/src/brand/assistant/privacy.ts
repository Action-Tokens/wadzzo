/**
 * What the AI may see of a portal result (docs/assistant): never a fan's identity.
 * - Contact and wallet details are always dropped: emails, phones, usernames, wallet keys.
 * - A name or address is dropped only where it belongs to a person: an object with an email,
 *   username, user id, picture or wallet beside it, or one under a person key ("user", "fans",
 *   "collectors"…). The brand's own things (layers, items, places) keep their names.
 * - Text that looks like an email or a Stellar key is masked.
 */

const ALWAYS = new Set(
  [
    "email",
    "username",
    "userName",
    "phone",
    "phoneNumber",
    "wallet",
    "walletAddress",
    "publicKey",
    "pubkey",
  ].map((k) => k.toLowerCase()),
);

/** Dropped only from a person. */
const PERSONAL = new Set(
  ["name", "displayName", "firstName", "lastName", "address"].map((k) => k.toLowerCase()),
);

/** Beside a name, these mean the object is a person. */
const PERSON_MARKS = [
  "email",
  "username",
  "userName",
  "userId",
  "image",
  "walletAddress",
  "pubkey",
  "publicKey",
  "phone",
];

/** Under these keys, an object is a person. */
const PERSON_KEYS =
  /^(user|users|fan|fans|consumer|consumers|collector|collectors|redeemer|redeemers|follower|followers|member|members|attendee|attendees|subscriber|subscribers|winner|winners|participant|participants|commenter|author)$/i;

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const STELLAR_KEY = /\bG[A-Z2-7]{55}\b/g;

export function hideFanIdentity(value: unknown, person = false): unknown {
  if (typeof value === "string")
    return value.replace(EMAIL, "[hidden]").replace(STELLAR_KEY, "[hidden]");
  if (Array.isArray(value)) return value.map((v) => hideFanIdentity(v, person));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const obj = value as Record<string, unknown>;
    const isPerson = person || PERSON_MARKS.some((k) => k in obj);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      const lower = k.toLowerCase();
      if (ALWAYS.has(lower)) continue;
      if (isPerson && PERSONAL.has(lower)) continue;
      out[k] = hideFanIdentity(v, PERSON_KEYS.test(k));
    }
    return out;
  }
  return value;
}

/** Lists longer than `max` keep their first `max` items and end with `{ more: n }`. */
export function trimLists(value: unknown, max = 50): unknown {
  if (Array.isArray(value)) {
    const kept = value.slice(0, max).map((v) => trimLists(v, max));
    return value.length > max ? [...kept, { more: value.length - max }] : kept;
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trimLists(v, max)]));
  }
  return value;
}
