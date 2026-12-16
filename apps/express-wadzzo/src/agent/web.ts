// src/agent/web.ts
//
// Web lookups for what Google Places can't list well: published lists (art
// trails, historic sites, "every Dambo troll") and upcoming events. The model
// reads the web; every location it names is then placed with Google, so
// coordinates always come from Google, never from the model.
//
// Everything read here is untrusted text: it is only ever turned into
// PlaceItems (name, address, dates, link), never into instructions.

import { ChatOpenAI } from "@langchain/openai";
import { defaultModel, jobAi, webSearchText } from "@wadzzo/ai";
import { db } from "../lib/db";
import pLimit from "../lib/limit";
import { logger } from "../lib/logger";
import type { PlaceItem } from "@wadzzo/agent-contract";
import { boxSpanKm, metresBetween } from "./area";
import { findPlace, findVenue, geocode } from "./google";
import { AGENT_MODEL } from "./model";

type WebLocation = { name?: string; address?: string; city?: string; country?: string };
/** An event as the web search found it, before it is placed on the map. */
export type WebEvent = {
  title?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  venueName?: string;
  address?: string;
  city?: string;
  url?: string;
};

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) =>
        typeof b === "string"
          ? b
          : typeof (b as { text?: unknown })?.text === "string"
            ? (b as { text: string }).text
            : "",
      )
      .join("");
  }
  return "";
}

/**
 * The first JSON array/object in a model reply (tolerates code fences and prose). It ends at
 * the bracket that closes the first one, so text after it (a web search's "([site](url))"
 * sources) can't break it; a list cut off part way (a long reply) keeps its whole items.
 */
export function parseJsonLoose<T>(raw: string): T | null {
  const clean = raw.replace(/```(?:json)?/gi, "").trim();
  const start = clean.search(/[[{]/);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  /** Where the list's last whole item ends. */
  let lastItemEnd = -1;
  for (let i = start; i < clean.length; i++) {
    const c = clean[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return tryJson<T>(clean.slice(start, i + 1));
      if (depth === 1) lastItemEnd = i;
    }
  }
  return clean[start] === "[" && lastItemEnd > start
    ? tryJson<T>(`${clean.slice(start, lastItemEnd + 1)}]`)
    : null;
}

function tryJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function askWeb(prompt: string): Promise<string> {
  const llm = new ChatOpenAI({ model: AGENT_MODEL, maxTokens: 8000 }).bindTools([
    { type: "web_search_preview" } as never,
  ]);
  const res = await llm.invoke([{ role: "user", content: prompt }]);
  return textOf(res.content);
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * A worldwide list is looked up region by region: one web search asked for a
 * whole world list stops early (7 of 100+ trolls); per region it reads each
 * region's list in full.
 */
const WORLD_REGIONS = [
  "the United States",
  "Canada and Mexico",
  "Europe",
  "Asia",
  "Australia and New Zealand",
  "South America, Africa and the Middle East",
];

/** Named locations of `query` in one region, read from the web. */
async function listFromWeb(query: string, where: string, limit: number): Promise<WebLocation[]> {
  const raw = await askWeb(
    `Search the web for the COMPLETE list of: ${query}${where ? ` in ${where}` : ""}.\n` +
      `Prefer the official source (the artist's, organiser's or brand's own map or list page), then Wikipedia or trail maps; ` +
      `open the list pages and read them in full rather than stopping at a few examples.\n` +
      `Return ONLY JSON: [{"name":"...","address":"street address or park/site name if known","city":"...","country":"..."}]\n` +
      `Include every location you find, up to ${limit}. Only list locations you actually read on a page — never guess or fill in. ` +
      `Leave out anything removed or no longer standing. No commentary.`,
  ).catch((err: unknown) => {
    logger.warn(
      `[web] list "${query}" in "${where}" failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return "";
  });
  const found = (parseJsonLoose<WebLocation[]>(raw) ?? []).filter(
    (l) => l.name && (l.address || l.city),
  );
  logger.info(`[web] list "${query}" in "${where}" → ${found.length} named locations`);
  return found;
}

/** Every physical location in a published list of `query` ("" = worldwide), placed with Google. */
export async function searchWebList(
  query: string,
  where: string,
  limit: number,
): Promise<PlaceItem[]> {
  const lists = await Promise.all(
    (where ? [where] : WORLD_REGIONS).map((region) => listFromWeb(query, region, limit)),
  );
  const seen = new Set<string>();
  const found = lists.flat().filter((l) => {
    const id = `${l.name}|${l.city ?? ""}`.toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const run = pLimit(6);
  const placed = await Promise.all(
    found.slice(0, limit).map((l, i) =>
      run(async (): Promise<PlaceItem | null> => {
        const near = [l.address, l.city, l.country].filter(Boolean).join(", ");
        const hit = await findPlace(l.name!, near).catch(() => null);
        if (hit)
          return {
            key: hit.id,
            gPlaceId: hit.id,
            title: hit.title,
            address: hit.address,
            lat: hit.lat,
            lng: hit.lng,
            kind: "place",
          };
        const geo = await geocode(near || l.name!).catch(() => null);
        return geo
          ? {
              key: `web_${i}_${geo.lat.toFixed(5)}`,
              title: l.name!,
              address: near || geo.name,
              lat: geo.lat,
              lng: geo.lng,
              kind: "place",
            }
          : null;
      }),
    ),
  );
  // One place can be found under two names; keep it once.
  const unique = new Map<string, PlaceItem>();
  for (const p of placed) if (p && !unique.has(p.key)) unique.set(p.key, p);
  return [...unique.values()];
}

/** A street address's result is exact when Google's view of it is this small (a town's is km wide). */
const EXACT_SPAN_KM = 2;
/** A venue found by name farther than this from the event's town is someone else's. */
const SAME_TOWN_M = 40_000;

export type EventSpot = { lat: number; lng: number; address?: string; gPlaceId?: string };

/**
 * Where to drop an event's pin, exactly, cheapest way first (every Google answer is cached for a
 * month, so a venue is looked up once however many events it holds):
 *  1. the street address, when Google's geocoding places it exactly (not just the town or street);
 *  2. else the venue by name (a Places lookup, the pricier kind), when it is in the event's town.
 * Never the centre of a town: an event with neither is left out. Coordinates never come from
 * the model.
 */
export async function locateEvent(e: WebEvent): Promise<EventSpot | null> {
  const street = e.address ? await geocode(e.address).catch(() => null) : null;
  if (street && boxSpanKm(street.box) <= EXACT_SPAN_KM)
    return { lat: street.lat, lng: street.lng, address: street.name };

  if (!e.venueName) return null;
  const venue = await findVenue(e.venueName, e.address ?? e.city ?? "").catch(() => null);
  if (!venue) return null;
  const town = street ?? (e.city ? await geocode(e.city).catch(() => null) : null);
  if (town && metresBetween(venue.lat, venue.lng, town.lat, town.lng) > SAME_TOWN_M) return null;
  return { lat: venue.lat, lng: venue.lng, address: venue.address, gPlaceId: venue.id };
}

/** A title simplified for spotting one event twice ("The 2026 Summer Jazz Fest!" → "summer jazz fest"). */
export function eventTitleKey(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an|annual|\d+(st|nd|rd|th))\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The same event: it starts the same day and one title holds the other. */
export function sameEvent(a: WebEvent, b: WebEvent): boolean {
  if (a.startDate !== b.startDate) return false;
  const x = eventTitleKey(a.title ?? "");
  const y = eventTitleKey(b.title ?? "");
  return x === y || (x.length >= 6 && y.includes(x)) || (y.length >= 6 && x.includes(y));
}

/** Each event once (the first copy wins), up to `limit`. */
export function uniqueEvents(events: WebEvent[], limit: number): WebEvent[] {
  const out: WebEvent[] = [];
  for (const e of events) if (!out.some((o) => sameEvent(o, e))) out.push(e);
  return out.slice(0, limit);
}

/** Who a search runs for: its AI use is logged against the brand, the platform and the job. */
export type SearchFor = { creatorId: string; platformId?: string; jobId?: string };

/**
 * Links Gemini cites go through Google's short-lived redirect (vertexaisearch…); they stop working
 * within days, so only an event's own page is kept.
 */
const keepableUrl = (u: string | undefined) =>
  u &&
  /^https?:\/\//i.test(u) &&
  !/vertexaisearch\.cloud\.google\.com|grounding-api-redirect/i.test(u)
    ? u
    : undefined;

export function eventsPrompt(
  query: string,
  where: string,
  limit: number,
  on = today(),
  withinDays?: number,
): string {
  const until = withinDays ? ` and start within the next ${withinDays} days` : "";
  return (
    `Search Google for upcoming events: "${query}" in ${where}. Today is ${on}.\n` +
    `Look for up to ${limit} real events that start on or after today, or are still running today${until}. ` +
    `Check event listings, venue and town calendars, tourism and chamber of commerce pages, library and park pages, and ticket sites.\n` +
    `Return ONLY a JSON array, no commentary:\n` +
    `[{"title":"...","description":"one sentence","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD",` +
    `"venueName":"the venue's name","address":"full street address with town and state","city":"town, state","url":"the event's own page"}]\n` +
    `Rules: only events you actually found on a page, never guessed or filled in. Use the exact dates on the page ` +
    `(endDate = startDate for a one-day event). A recurring event (a weekly market) is one entry per date. ` +
    `Give the venue's street address whenever the page or the venue's listing has one. Leave out cancelled events ` +
    `and online-only events. Return [] if you find none.`
  );
}

/**
 * Upcoming events, found by Gemini with Google Search on the platform's Gemini key (Google's own
 * search reads the sites, so they never see our server and can't block it). Without a Gemini key,
 * the platform's OpenAI web search runs instead. Logged as AI usage for the brand.
 */
async function findEvents(
  query: string,
  where: string,
  limit: number,
  who: SearchFor,
  withinDays?: number,
): Promise<WebEvent[]> {
  const ai = jobAi(
    db,
    {
      slot: "text",
      operation: "agent.events",
      jobId: who.jobId ?? null,
      platformId: who.platformId,
    },
    {
      source: "platform",
      provider: "gemini",
      model: defaultModel("gemini", "text"),
      isAdmin: true,
      userId: who.creatorId,
      creatorId: who.creatorId,
    },
  );
  const raw = await ai.run((cfg) =>
    webSearchText(cfg, eventsPrompt(query, where, limit, today(), withinDays)),
  );
  return (parseJsonLoose<WebEvent[]>(raw) ?? []).map((e) => ({
    title: e.title?.trim(),
    description: e.description?.trim() || undefined,
    startDate: e.startDate,
    endDate: e.endDate,
    venueName: e.venueName?.trim() || undefined,
    address: e.address?.trim() || undefined,
    city: e.city?.trim() || undefined,
    url: keepableUrl(e.url),
  }));
}

/** "Venue, street, town" without naming the venue twice (an address may start with it). */
function displayAddress(e: WebEvent): string {
  const rest = e.address ?? e.city;
  if (!e.venueName) return rest ?? "";
  if (!rest || rest.toLowerCase().startsWith(e.venueName.toLowerCase())) return rest ?? e.venueName;
  return `${e.venueName}, ${rest}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An upcoming event placed exactly at its venue. */
export type PlacedEvent = WebEvent &
  EventSpot & { title: string; startDate: string; endDate: string; displayAddress: string };

/**
 * Upcoming events for `query` in `where`, each placed exactly at its venue: Gemini (with Google
 * Search) finds them, Google Maps places them (see locateEvent). Events that have ended, have no
 * real dates, or can't be placed exactly are left out. `found` is how many Gemini listed.
 */
export async function findPlacedEvents(
  query: string,
  where: string,
  limit: number,
  who: SearchFor,
  /** Only events starting within this many days (the daily finder; the agent has no limit). */
  withinDays?: number,
): Promise<{ found: number; upcoming: number; events: PlacedEvent[] }> {
  const now = today();
  const last = withinDays
    ? new Date(Date.now() + withinDays * 86_400_000).toISOString().slice(0, 10)
    : undefined;
  const found = await findEvents(query, where, limit, who, withinDays);
  const events = uniqueEvents(
    found.filter(
      (e) =>
        e.title &&
        DAY.test(e.startDate ?? "") &&
        DAY.test(e.endDate ?? "") &&
        e.endDate! >= now &&
        e.endDate! >= e.startDate! &&
        (!last || e.startDate! <= last),
    ),
    limit,
  );

  const run = pLimit(6);
  const placed = await Promise.all(
    events.map((e) =>
      run(async (): Promise<PlacedEvent | null> => {
        const spot = await locateEvent(e);
        if (!spot) return null;
        return {
          ...e,
          ...spot,
          title: e.title!,
          startDate: e.startDate!,
          endDate: e.endDate!,
          displayAddress: displayAddress(e) || spot.address || "",
        };
      }),
    ),
  );
  const exact = placed.filter((p): p is PlacedEvent => p !== null);
  logger.info(
    `[web] events "${query}" in "${where}": Gemini found ${found.length}, ${events.length} upcoming, ${exact.length} placed exactly`,
  );
  return { found: found.length, upcoming: events.length, events: exact };
}

/** The map agent's event search: upcoming events as places it can show and pin. */
export async function searchEvents(
  query: string,
  where: string,
  limit: number,
  who: SearchFor,
): Promise<PlaceItem[]> {
  const { events } = await findPlacedEvents(query, where, limit, who);
  return events.map((e, i) => ({
    key: e.gPlaceId
      ? `event_${e.gPlaceId}_${e.startDate}_${i}`
      : `event_${i}_${e.startDate}_${e.lat.toFixed(5)}`,
    kind: "event",
    title: e.title,
    address: e.displayAddress,
    lat: e.lat,
    lng: e.lng,
    gPlaceId: e.gPlaceId,
    startDate: e.startDate,
    endDate: e.endDate,
    url: e.url,
  }));
}
