/**
 * The map agent's contract between the task server (which runs the agent) and
 * the brand app (which shows it and carries out confirmed actions).
 *
 * This package is the only definition: `apps/express-wadzzo` and `apps/brand`
 * both import it, so the two sides can't drift apart.
 */

// ─── Progress ────────────────────────────────────────────────────────────────

/** One thing the agent is doing or did, e.g. "Searching parks in Clinton County…". */
export type AgentStep = {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  /** Outcome once finished, e.g. "Found 12 places". */
  detail?: string;
};

// ─── Items shown in cards ────────────────────────────────────────────────────

export type PinTypeName = "EVENT" | "BOUNTY" | "EXPERIENCE" | "LAUNCH" | "OTHER" | "LANDMARK";

/** A real-world place (or event venue) found by a search, not yet a pin. */
export type PlaceItem = {
  key: string;
  title: string;
  address?: string;
  lat: number;
  lng: number;
  kind: "place" | "event";
  startDate?: string;
  endDate?: string;
  url?: string;
  image?: string;
  gPlaceId?: string;
  /** The brand already has a pin within a few metres of it. */
  alreadyPinned?: boolean;
};

export type PinStatus = "active" | "upcoming" | "expired" | "in_review" | "rejected";

export type PinItem = {
  id: string;
  title: string;
  type: PinTypeName;
  lat: number;
  lng: number;
  startDate: string;
  endDate: string;
  status: PinStatus;
  locations: number;
  collected: number;
  image?: string | null;
  hotspotId?: string | null;
  /** The game fans win to collect it (docs/collect-games): a game's id or "surprise"; null = none. */
  collectGame?: string | null;
  /** Whose it is, when the chat covers several brands. */
  brand?: string;
};

export type HotspotItem = {
  id: string;
  title: string;
  isActive: boolean;
  dropEveryDays: number;
  pinDurationDays: number;
  startDate: string;
  endDate: string;
  autoCollect: boolean;
  /** The game fans win to collect it (docs/collect-games): a game's id or "surprise"; null = none. */
  collectGame?: string | null;
  drops: number;
  /** Stored [lat, lng] polygon Feature (map kit format). */
  geoJson: unknown;
  /** Whose it is, when the chat covers several brands. */
  brand?: string;
};

export type EventItem = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  venueName?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  rsvps: number;
  /** Whose it is, when the chat covers several brands. */
  brand?: string;
};

export type AnnouncementItem = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: string;
  expiresAt?: string | null;
  comments: number;
};

/** A fan who collected the brand's pins. Shown to the brand only, never sent to the AI. */
export type CollectorItem = {
  name: string | null;
  email: string | null;
  collected: number;
  redeemed: number;
  lastAt: string;
};

export type ReportStat = { label: string; value: string; hint?: string };
export type ReportBar = { label: string; value: number };

// ─── Cards ───────────────────────────────────────────────────────────────────

export type ChoiceOption = { id: string; label: string; description?: string };

export type AgentBlock =
  | {
      kind: "choices";
      id: string;
      question: string;
      options: ChoiceOption[];
      multiple: boolean;
      /** Offer a free-text answer as well. */
      allowOther: boolean;
      /** Labels the person picked, once answered. */
      answered?: string[];
    }
  | {
      kind: "places";
      id: string;
      title: string;
      items: PlaceItem[];
      area?: string;
    }
  | { kind: "pins"; id: string; title: string; items: PinItem[] }
  | { kind: "hotspots"; id: string; title: string; items: HotspotItem[] }
  | { kind: "events"; id: string; title: string; items: EventItem[] }
  | {
      kind: "announcements";
      id: string;
      title: string;
      items: AnnouncementItem[];
    }
  | {
      kind: "collectors";
      id: string;
      title: string;
      items: CollectorItem[];
      total: number;
    }
  | {
      kind: "report";
      id: string;
      title: string;
      stats: ReportStat[];
      bars?: { title: string; items: ReportBar[] };
      note?: string;
    }
  | {
      kind: "proposal";
      id: string;
      actionId: string;
      action: ProposedAction;
      summary: string;
    }
  /** "Tap where you want it": the person taps up to `max` points on the map. */
  | {
      kind: "pick_on_map";
      id: string;
      question: string;
      max: number;
      /** A hunt's start and spots: the taps are joined in order by a dashed trail on the map. */
      trail?: boolean;
      /** The points picked, once answered. */
      answered?: { lat: number; lng: number }[];
    }
  /** A big button to a portal page (`isInternalHref`), e.g. "Open the hunt maker". */
  | { kind: "open_page"; id: string; label: string; href: string; note?: string };

export type AgentBlockKind = AgentBlock["kind"];

// ─── Proposed changes (carried out by the brand app after confirmation) ─────

/**
 * How new pins are drawn on the map: the shape, and what is shown inside it.
 * Left out, pins get the brand's default look (a circle with its logo).
 */
export type PinLookChoice = {
  /** A built-in shape id ("circle", "star"…) or the id of one of the brand's saved shapes. */
  shape: string;
  /** What fills the shape: the brand's logo, the pin's own image, or nothing. */
  fill?: "BRAND" | "PIN" | "NONE";
  /** A hex colour such as "#22c55e", or null for the app's own. */
  color?: string | null;
  /** The ⚡ badge on auto-collect pins. */
  autoBadge?: boolean;
  /** How the image sits inside the shape: zoom from 1 up, x and y from -1 to 1. */
  imageFit?: { zoom: number; x: number; y: number } | null;
};

export type PinDefaults = {
  type: PinTypeName;
  startDate: string;
  endDate: string;
  autoCollect: boolean;
  /** The game fans win to collect it (docs/collect-games): a game's id or "surprise"; null = none. */
  collectGame?: string | null;
  /** Collectible copies dropped at each place. */
  pinNumber: number;
  /** Each pin drops at a random place within this many metres of its spot. */
  radius: number;
  /** Total collections allowed per pin, at least 1 (UNLIMITED_COLLECTIONS = no practical limit). */
  collectionLimit: number;
  /** One pin per place, or every place in one pin. */
  grouping: "per-location" | "single-group";
  /** How the pins are drawn; the brand's default look when left out. */
  look?: PinLookChoice;
};

/** The "unlimited" collection limit, as the pin tools have always stored it. */
export const UNLIMITED_COLLECTIONS = 999_999;

export type PinChanges = {
  title?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  link?: string;
  image?: string;
  collectionLimit?: number;
  autoCollect?: boolean;
  /** The game fans win to collect it (docs/collect-games): a game's id or "surprise"; null = none. */
  collectGame?: string | null;
  look?: PinLookChoice;
};

export type HotspotChanges = {
  startDate?: string;
  endDate?: string;
  dropEveryDays?: number;
  pinDurationDays?: number;
  autoCollect?: boolean;
  /** The game fans win to collect it (docs/collect-games): a game's id or "surprise"; null = none. */
  collectGame?: string | null;
  /** Applies to every drop, past and future. */
  look?: PinLookChoice;
};

export type HotspotDraft = {
  title: string;
  description?: string;
  /** Circle centre and radius. */
  lat: number;
  lng: number;
  radiusMetres: number;
  type: PinTypeName;
  startDate: string;
  endDate: string;
  dropEveryDays: number;
  pinDurationDays: number;
  pinNumber: number;
  collectionLimit: number;
  autoCollect: boolean;
  /** The game fans win to collect it (docs/collect-games): a game's id or "surprise"; null = none. */
  collectGame?: string | null;
  look?: PinLookChoice;
};

export type EventDraft = {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  venueName?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  link?: string | null;
  capacity?: number | null;
};

export type AnnouncementDraft = {
  title: string;
  body: string;
  pinned: boolean;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  expiresAt?: string | null;
};

/** One spot of a hunt made in the chat: where it is, its name and the clue fans read. */
export type HuntSpotDraft = { lat: number; lng: number; title: string; clue: string };

/**
 * A treasure hunt made in the chat (docs/hunts, docs/assistant). On the card the brand edits
 * the name and clues and adds a cover; the browser draws the paper map; then it is saved and
 * sent for review.
 */
export type HuntDraft = {
  /** At most 22 characters: it is written on the paper map. */
  title: string;
  description?: string;
  /** Where fans begin: spot 1's place (the brand app uses spot 1 whatever this says). */
  start: { lat: number; lng: number };
  /** In order; the last one is the end. */
  spots: HuntSpotDraft[];
  order: "ORDERED" | "ANY";
  startDate: string;
  endDate: string;
};

/** What a hunt change from the chat may set (docs/hunts): its name, clues and end. */
export type HuntChanges = {
  title?: string;
  /** `spot` counts from 1, in the hunt's order. */
  clues?: { spot: number; clue: string }[];
  endDate?: string;
};

/**
 * A catalogue function named in a `run_action` proposal (docs/assistant). `wallet`: the
 * brand's wallet signs it, so the card runs it in the browser.
 */
export type CatalogueRef = { id: string; title: string; danger: boolean; wallet?: boolean };

/** One box on an assistant card, made from the function's input (docs/assistant). */
export type CardField = {
  key: string;
  label: string;
  /** "summary": shown, not editable (lists, nested values). */
  kind:
    | "text"
    | "textarea"
    | "number"
    | "switch"
    | "choice"
    | "datetime"
    | "picture"
    /** One file of the kind the `typeKey` box says (image, video, music, 3D model). */
    | "media"
    /** Several files, as `{ url, type }` (a post's or bounty's attachments). */
    | "medias"
    | "color"
    | "summary";
  /** For "media": the box that says what kind of file it is (e.g. "mediaType"). */
  typeKey?: string;
  /** For "media" with no such box: the one kind of file it takes ("THREE_D": a 3D model). */
  fileType?: string;
  options?: string[];
  min?: number;
  /** The number must be above `min`, not equal to it. */
  minExclusive?: boolean;
  max?: number;
  /** Whole numbers only. */
  integer?: boolean;
  minLength?: number;
  maxLength?: number;
  required: boolean;
  /** May be empty but must be sent: empty is sent as null ("no limit"). */
  nullable?: boolean;
};

/** Items named in a proposal, for showing what it touches. */
export type NamedRef = { id: string; title: string };

export type ProposedAction =
  | { type: "create_pins"; items: PlaceItem[]; defaults: PinDefaults }
  | { type: "update_pins"; pins: NamedRef[]; changes: PinChanges }
  | { type: "hide_pins"; pins: NamedRef[] }
  | {
      type: "hotspot_state";
      hotspot: NamedRef;
      op: "pause" | "resume" | "delete";
    }
  | { type: "update_hotspot"; hotspot: NamedRef; changes: HotspotChanges }
  | { type: "create_hotspot"; hotspot: HotspotDraft }
  | { type: "create_hunt"; hunt: HuntDraft }
  | { type: "update_hunt"; hunt: NamedRef; changes: HuntChanges }
  | { type: "create_event"; event: EventDraft }
  | { type: "update_event"; event: NamedRef; changes: Partial<EventDraft> }
  | { type: "delete_event"; event: NamedRef }
  | { type: "create_announcement"; announcement: AnnouncementDraft }
  | {
      type: "update_announcement";
      announcement: NamedRef;
      changes: Partial<AnnouncementDraft>;
    }
  | { type: "delete_announcement"; announcement: NamedRef }
  /** One of the brand's own portal functions (docs/assistant), confirmed on a card. */
  | { type: "run_action"; action: CatalogueRef; input: unknown; fields?: CardField[] }
  /** Only in chats from before hunts (docs/hunts): shown, never carried out. */
  | { type: "create_trail" | "update_trail"; trail: { title: string } };

export type ProposedActionType = ProposedAction["type"];

/** What the person may adjust on a proposal card before confirming. */
export type ActionEdits = {
  /** create_pins: the place keys to keep (default: all). */
  keep?: string[];
  /** create_pins: changed defaults. */
  defaults?: Partial<PinDefaults>;
  /**
   * create_event / create_announcement / create_hotspot: changed draft fields. create_hunt: also
   * `coverImage`, and the paper map the browser drew (`mapImage`, `pictureOf`).
   */
  draft?: Record<string, unknown>;
  /** run_action: the card's edited boxes (only its editable fields are used). */
  input?: Record<string, unknown>;
};

export type ActionStatus = "pending" | "running" | "done" | "failed" | "cancelled";

// ─── Agent run (one job on the task server) ─────────────────────────────────

/**
 * Which key and model the worker uses for a job's AI, decided by the brand app when it queues the
 * job (see @wadzzo/ai routeForJob). No secrets: the worker reads a brand's key itself. Jobs
 * queued before this existed have none and run on the platform's default.
 */
export type JobAiRoutePayload = {
  source: "brand" | "platform";
  provider: "openai" | "gemini";
  model: string;
  isAdmin: boolean;
  /** The person who asked (the agent's job is the brand's, so it's carried here). */
  userId: string;
  /** The brand billed; null for an admin acting without one. */
  creatorId: string | null;
};

/** What the brand app sends to start a run. History is read from the database. */
export type AgentRunPayload = {
  conversationId: string;
  creatorId: string;
  platformId: string;
  /** The person's IANA time zone, so "today" and "this weekend" mean their dates. */
  timeZone?: string;
  /** The portal page the person is on (pathname), for `pageArea`. */
  page?: string;
  /** The layer new things go in (docs/layers); null = Regular. Left out in older jobs. */
  layerId?: string | null;
  /** May use the brand's portal functions (find_actions / run_action): the brand itself, not an admin. */
  engine?: boolean;
  /** An admin of the platform is chatting for the brand (Admin › All maps): no portal pages. */
  admin?: boolean;
  /**
   * An admin chatting for several brands at once (Admin's brand picker): every brand, `creatorId`
   * first, each checked by the portal. Lookups cover them all, and what is made is made once per
   * brand. Left out for one brand.
   */
  brandIds?: string[];
  /** The person's wallet type, for the session portal functions run with. No secrets. */
  walletType?: string;
  ai?: JobAiRoutePayload;
};

/** A finished run: the assistant message the task server saved. */
/** A finished answer, or a run the person stopped (the portal saved "Stopped." itself). */
export type AgentRunResult = { messageId: string } | { stopped: true };

// ─── Map style helper (the editor's "Ask AI", one job on the task server) ───

/**
 * One change the AI proposes to a map's style. The editor shows them to the person, who picks
 * which to apply (as one undo step). `@wadzzo/map-style` checks and applies them.
 */
export type StyleEdit =
  /** A paint or layout property of a style layer (a value or a Mapbox expression; null clears it). */
  | {
      op: "setProperty";
      layer: string;
      kind: "paint" | "layout";
      name: string;
      value: unknown;
    }
  | { op: "setVisibility"; layer: string; visible: boolean }
  /** A layer's filter (an expression; null removes it). */
  | { op: "setFilter"; layer: string; filter: unknown }
  | { op: "setZoomRange"; layer: string; minzoom?: number; maxzoom?: number }
  /** An option of an imported basemap (Mapbox Standard): lightPreset, colorWater…; null = default. */
  | { op: "setConfig"; importId: string; key: string; value: string | number | boolean | null }
  /** A whole-map setting; null turns it off. */
  | {
      op: "setRoot";
      key: "fog" | "lights" | "terrain" | "projection" | "snow" | "rain";
      value: unknown;
    }
  /** Swaps one font stack for another on every label layer. */
  | { op: "replaceFont"; from: string[]; to: string[] }
  /**
   * Whole-map edits: one edit changes many layers at once, so "make it warmer" or "roads 40%
   * wider" is a few edits instead of one per layer. Each covers `scope` (every layer when empty).
   * Colour changes: hue turns the colour wheel (degrees), saturation and lightness multiply
   * (1 = same), tint blends toward a colour (amount 0–1).
   */
  | {
      op: "adjustColors";
      scope?: EditScope;
      hue?: number;
      saturation?: number;
      lightness?: number;
      tint?: { color: string; amount: number };
    }
  /** Moves every colour near `from` (within `tolerance` degrees of hue) toward `to`, keeping its shade. */
  | { op: "recolor"; scope?: EditScope; from: string; to: string; tolerance?: number }
  /** Multiplies a width, size or radius on every layer in scope that has it. */
  | { op: "scaleSizes"; scope?: EditScope; property: ScalableProperty; factor: number }
  /** Every label in scope to one font family, keeping each label's weight (bold stays bold). */
  | { op: "setFontFamily"; scope?: EditScope; family: string };

/** Which layers a whole-map edit covers: layers in these groups, or with these ids. Empty = all. */
export type EditScope = { groups?: string[]; layers?: string[] };

/** Size properties scaleSizes can multiply. */
export const SCALABLE_PROPERTIES = [
  "line-width",
  "text-size",
  "circle-radius",
  "icon-size",
  "text-halo-width",
  "circle-stroke-width",
] as const;
export type ScalableProperty = (typeof SCALABLE_PROPERTIES)[number];

/**
 * One part of a large Ask AI request (Water & land, Roads, Labels…), done by its own model call
 * that sees only these layer groups in full. `groups` are layer group names from the map, plus
 * "Basemap options" and "Map settings"; empty means the whole map.
 */
export type MapStylePlanPart = { id: string; title: string; instruction: string; groups: string[] };

/** How the AI means to do a request, shown to the person before any edits are made. */
export type MapStylePlan = { summary: string; parts: MapStylePlanPart[] };

/**
 * What the brand app queues: the map and which of its styles to change. The draft is read from
 * the database. mode "plan" only plans; mode "edit" (the default) makes the edits, part by part
 * when a plan is given; mode "look" looks at a picture of the previewed map and says what's off.
 */
export type MapStylePayload = {
  mapId: string;
  theme: "light" | "dark";
  prompt: string;
  mode?: "plan" | "edit" | "look";
  plan?: MapStylePlan;
  /** mode "look": the previewed map as a JPEG or PNG data URL. */
  image?: string;
  /** The plan job the plan came from (each plan runs once, without using another generation). */
  planJobId?: string;
  /** Earlier turns of this conversation (oldest first), so "a bit darker" has something to refer to. */
  history?: MapStyleTurn[];
  /** Colours the person wants the look built from (hex, at most 5). */
  palette?: string[];
  /** Plan group names the person limited the request to; none means the whole map. */
  scope?: string[];
  ai?: JobAiRoutePayload;
};

/** One finished turn of an Ask AI conversation: what was asked and what the AI said it did. */
export type MapStyleTurn = { prompt: string; summary: string };

/** A short question when a request is too vague to act on, with 2–4 answers to pick from. */
export type MapStyleQuestion = { text: string; options: string[] };

/** What the AI saw in a picture of the previewed map: a verdict and up to 4 notes. */
export type MapStyleLook = {
  good: boolean;
  /** A problem it saw, and a follow-up request that would fix it. */
  notes: { text: string; ask: string }[];
};

/** A finished run: a short summary and the edits that passed the checks. */
export type MapStyleResult = {
  summary: string;
  edits: { id: string; label: string; edit: StyleEdit }[];
  /** Edits the model proposed that didn't pass (unknown layer, invalid value…), with why. */
  skipped: { label: string; reason: string }[];
  /** Planning runs: the plan to show (no edits yet). */
  plan?: MapStylePlan;
  /** Planning runs: set instead of a plan when the request is too vague. */
  question?: MapStyleQuestion;
  /** "look" runs: what the AI saw. */
  look?: MapStyleLook;
  /**
   * Set on a result so far, while a run made part by part is still going: how many of its parts
   * are done (their edits are in `edits`). The final result has none.
   */
  soFar?: { done: number; total: number };
};

// ─── Where the person is ─────────────────────────────────────────────────────

/** The part of the brand portal a page belongs to: picks examples and what to look up first. */
export type AssistantPage =
  "map" | "store" | "posts" | "events" | "reports" | "redeem" | "ai" | "settings" | "other";

const AREA_BY_SEGMENT: Record<string, AssistantPage> = {
  pins: "map",
  stores: "store",
  posts: "posts",
  events: "events",
  reports: "reports",
  redeem: "redeem",
  ai: "ai",
  settings: "settings",
};

/** "/stores/abc" → "store". */
export function pageArea(pathname: string): AssistantPage {
  const first = pathname.split("?")[0]!.split("/").find(Boolean) ?? "";
  return AREA_BY_SEGMENT[first] ?? "other";
}

/** A path inside the portal ("/stores"), never another site ("//x", "https:", "/\\x") or a script. */
export function isInternalHref(href: string): boolean {
  return /^\/(?![/\\])/.test(href);
}
