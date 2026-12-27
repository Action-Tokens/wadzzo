import type { ArPinGame } from "./games";

/**
 * ── Wadzzo AR domain types ─────────────────────────────────────────────────
 *
 * These mirror what `LocationGroup` + `Location` + `LocationConsumer` +
 * `Creator` can produce in one query, flattened the way the UI actually
 * consumes it. Deliberately close in shape to `~/types/game/location.ts` in
 * the main webapp so the tRPC routers can hydrate this directly — but with
 * camelCase names, real `Date`-able ISO strings, and the derived fields
 * (rarity, status, distance) the game UI needs and the old payload lacks.
 */

/**
 * How a pin proves you're physically there. One per pin, chosen when the
 * brand places it, because the right method depends on the physical context:
 * a mural can't have a QR sticker, a basement café can't rely on GPS.
 */
export type DetectionMethod = "gps" | "qr" | "image";

/**
 * Access tier. Not a column — derived from `ItemPrivacy` plus where the drop's
 * subscription sits in its creator's own tier ladder, so a brand never picks
 * its own rarity and the ladder stays comparable across brands.
 * @see deriveRarity
 */
export type Rarity = "common" | "rare" | "epic" | "legendary" | "mythic";

/**
 * Everything that decides whether the Capture button is live. Ordered by
 * precedence: a collected pin reads "collected" even if it has also expired,
 * because that's the fact the collector cares about.
 */
export type PinStatus = "collected" | "expired" | "depleted" | "locked" | "collectible";

/** `LocationGroup.type` — what kind of stop the brand says this is. */
export type ArPinType = "EVENT" | "BOUNTY" | "EXPERIENCE" | "LAUNCH" | "OTHER" | "LANDMARK";

export interface ArPin {
  id: string;
  type: ArPinType;
  lat: number;
  lng: number;
  title: string;
  description: string;
  /** Card art. Falls back to the brand avatar server-side, never empty. */
  imageUrl: string;
  link: string | null;

  brandId: string;
  brandName: string;
  brandImageUrl: string;

  /** Claims left in the drop. 0 means depleted for everyone. */
  remaining: number;
  /**
   * Original drop size, or null when the brand set no real cap. Most live
   * drops are uncapped (`LocationGroup.limit` is a 999999 sentinel), so any
   * "x of y" display has to omit the denominator rather than print it.
   */
  supply: number | null;
  /**
   * Resolved server-side: ranking a tier needs the creator's whole ladder,
   * which no single pin row carries.
   */
  rarity: Rarity;

  /** Claimed without tapping Capture, if the collector opted in. */
  autoCollect: boolean;
  /**
   * How the brand chose to draw the pin, resolved server-side with every
   * fallback applied. Optional: older servers don't send it, and the maps then
   * draw the default circle with the brand's image.
   */
  look?: PinMarkerLook;
  /**
   * The game a fan plays to collect it in the camera view (docs/collect-games). Null for a hunt's
   * spot, which is taken as its puzzle piece. Optional: older servers don't send it.
   */
  game?: ArPinGame | null;
  detection: DetectionMethod;

  /** ISO. Null means the drop never expires. */
  endsAt: string | null;

  // ── Per-collector state (null / false for a logged-out viewer) ──────────
  collected: boolean;
  collectedAt: string | null;
  redeemCode: string | null;
  isRedeemed: boolean | null;
  /**
   * Gated behind something the viewer hasn't met — following the brand, or
   * holding enough of its token. Every pin is visible to everyone; this is
   * what decides whether it can be captured, not whether it's on the map.
   */
  locked: boolean;
  /** Why it's locked, phrased as the action that unlocks it. Null if open. */
  lockReason: string | null;

  /**
   * This drop's own `LocationTag` labels. Distinct from `ArBrand.categories`,
   * which is the union of these across everything a brand has out — these are
   * what *this* drop was tagged with.
   */
  tags: string[];

  /**
   * The map layer (Hospital, School…) this drop is in, or null for a regular map pin. Optional:
   * older servers don't send it. The fan map shows regular pins by default and a layer's pins
   * only while that layer is picked (docs/layers).
   */
  layer?: ArPinLayer | null;
  /**
   * The treasure hunt this pin is a spot of (docs/hunts), or null for a regular drop. A hunt spot
   * is found in order and only through its hunt: the camera view draws it as its puzzle piece,
   * never as a coin. Optional: older servers don't send it.
   */
  hunt?: ArPinHunt | null;
}

/** The hunt a pin is a spot of: which one, and which of its spots. */
export interface ArPinHunt {
  id: string;
  title: string;
  /** 1 for the first spot. */
  position: number;
  /** How many spots the hunt has. */
  total: number;
}

/** A map layer as fan clients draw it: a chip with an icon (a lucide name) and a colour. */
export interface ArPinLayer {
  id: string;
  name: string;
  icon: string;
  color: string;
}

/**
 * A chip on the fan map's layer row (`GET /layers`): one brand's layer. `brand` is its brand's
 * name (two brands can both have a "Hospital"); pass `id` back to the pin list as `layer`.
 */
export interface ArMapLayer extends ArPinLayer {
  /** The brand's name (missing from an older server). */
  brand?: string;
  /** The brand's logo (missing from an older server). */
  brandImage?: string | null;
  pinCount: number;
  /** On every map, not tied to some maps (missing from an older server). */
  allMaps?: boolean;
  /**
   * The layer's published map design (docs/layers, layer designs): turning the layer on loads
   * it. Null = none; missing from an older server.
   */
  design?: { id: string; version: number; has3d: boolean } | null;
}

export interface ArBrand {
  id: string;
  name: string;
  /** `Creator.vanityURL`, falling back to a truncated pubkey. */
  handle: string;
  /**
   * No column backs this — `Creator` has a `bio` but no short line. Null
   * rather than a slice of the bio, which would just print the same words
   * twice on the brand page.
   */
  tagline: string | null;
  bio: string;
  avatarUrl: string;
  coverUrl: string | null;
  /** `Creator.approved` — the platform's own admin check, not a vanity badge. */
  verified: boolean;
  followed: boolean;
  followers: number;
  /** Live, approved drops this brand currently has on the map. */
  pinCount: number;
  /** The creator's own `LocationTag` labels, across their drops. */
  categories: string[];
  /**
   * No column backs this either. `LocationGroup` has coordinates but nothing
   * names a place, and reverse-geocoding every brand to print one word isn't
   * worth the round trips.
   */
  region: string | null;
}

export interface ArUser {
  id: string;
  name: string;
  handle: string;
  avatarUrl: string;
  /** Truncated Stellar pubkey, shown on the profile. */
  pubkey: string;
  joinedAt: string;
  collectedCount: number;
  brandsFollowed: number;
  /** Distance walked while collecting, in metres. A vanity stat, on purpose. */
  distanceTravelled: number;
  balance: number;
}

export interface ArSettings {
  /** Claim eligible pins automatically as you walk past them. */
  autoCollect: boolean;
  /** Show only pins from brands you follow. */
  followingOnly: boolean;
  haptics: boolean;
  sound: boolean;
  /** Keep the map rotated to your heading instead of north-up. */
  compassMode: boolean;
}

/** What the user is doing on the map, for the travel-mode direction sheet. */
export type TravelMode = "walk" | "cycle" | "transit" | "drive";

export interface Coords {
  lat: number;
  lng: number;
}

/**
 * A live GPS fix. `heading` and `speed` come straight off the Geolocation
 * API and are null indoors or when stationary — the puck has to cope.
 */
export interface GeoFix extends Coords {
  accuracy: number;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

// ── Events & announcements ─────────────────────────────────────────────────
// Dates are ISO strings rather than `Date`s so the tRPC (superjson) and the
// mobile REST (plain JSON) responses have one shape between them.

/** The brand line shown on every event and announcement. */
export interface ArEventBrand {
  id: string;
  name: string;
  imageUrl: string;
}

export interface ArEventCard {
  id: string;
  title: string;
  coverImage: string | null;
  startDate: string;
  /** Null for a single-moment event; treat it as ending when it starts. */
  endDate: string | null;
  venueName: string | null;
  address: string | null;
  /** True when a lat/lng was set — the detail page shows a mini map. */
  hasVenue: boolean;
  /** True when the brand added a ticket / livestream / registration link. */
  hasLink: boolean;
  brand: ArEventBrand;
  goingCount: number;
  /** Null = unlimited RSVPs. */
  capacity: number | null;
  viewer: { going: boolean };
}

export interface ArEventDetail extends ArEventCard {
  description: string;
  latitude: number | null;
  longitude: number | null;
  link: string | null;
  linkLabel: string | null;
  /** Linked drops — `id` is a `Location` id, the same one `pins.byId` takes. */
  pins: { id: string; title: string; imageUrl: string }[];
  bounties: { id: number; title: string; imageUrl: string | null }[];
  commentCount: number;
  isFull: boolean;
  isPast: boolean;
}

export interface ArAnnouncement {
  id: string;
  title: string;
  body: string;
  images: string[];
  pinned: boolean;
  ctaLabel: string | null;
  ctaUrl: string | null;
  expiresAt: string | null;
  createdAt: string;
  brand: ArEventBrand;
  commentCount: number;
}

export type ArCommentTarget = { kind: "event" | "announcement"; id: string };

export interface ArComment {
  id: string;
  content: string;
  createdAt: string;
  author: { id: string; name: string | null; image: string | null };
  mine: boolean;
}

/**
 * A pin's marker: an outline in a 100×100 box (already checked server-side —
 * see `resolvePinLook` in @wadzzo/schemas/pin-look), what fills it, and the badge.
 */
export interface PinMarkerLook {
  path: string;
  /** "bottom" shapes (a teardrop) stand on their tip; others sit centred on the spot. */
  anchor: "center" | "bottom";
  /** The brand's colour (fill without an image, outline with one). Null = the app's own. */
  color: string | null;
  /** The image inside the shape, or null for a solid colour. */
  imageUrl: string | null;
  imageFit: { zoom: number; x: number; y: number } | null;
  /** Show the ⚡ auto-collect badge. */
  autoBadge: boolean;
}
