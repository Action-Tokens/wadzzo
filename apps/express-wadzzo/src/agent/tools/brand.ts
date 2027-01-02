// src/agent/tools/brand.ts — reading the brand's own pins, hotspots, events and announcements.

import { z } from "zod";
import { db } from "../../lib/db";
import type { PinStatus } from "@wadzzo/agent-contract";
import { boxAround } from "../area";
import { geocode } from "../google";
import { defineTool, plural } from "./define";
import {
  builtInShapes,
  findHotspots,
  findHunts,
  findPins,
  listPinShapes,
  matchShapes,
  PIN_TYPES,
  brandOf,
  ownerWhere,
} from "./scope";
import { resolveArea } from "./search";
import { collectGameLabel } from "@wadzzo/schemas/collect-game";

const STATUSES = [
  "current",
  "active",
  "upcoming",
  "expired",
  "in_review",
  "rejected",
  "any",
] as const;
const STATUS_WORD: Record<(typeof STATUSES)[number], string> = {
  current: "",
  active: "active ",
  upcoming: "upcoming ",
  expired: "expired ",
  in_review: "in-review ",
  rejected: "rejected ",
  any: "",
};

/** The end of a pin's or hotspot's line when fans play a game for it. */
const gameWords = (game?: string | null) => (game ? ` | game: ${collectGameLabel(game)}` : "");

/** " | brand: X" on a line, when the chat is for several brands. */
const brandWords = (brand?: string) => (brand ? ` | brand: ${brand}` : "");

export const brandTools = [
  defineTool({
    name: "list_pin_shapes",
    description:
      "The pin shapes the brand can give new pins: its OWN saved shapes (e.g. a troll or a logo outline) and the built-in ones " +
      "(circle, square, hexagon, shield, star, teardrop). Returns an id and a name for each. Call it when the person mentions how pins should look, " +
      "before proposing pins or a hotspot when the brand has shapes of its own, or to change the look of existing pins.",
    schema: z.object({
      words: z
        .string()
        .max(80)
        .optional()
        .describe(
          'The person\'s own words about the look, e.g. "troll" or "Forest troll"; leave out if they didn\'t say. Matching shapes come back as `matches`.',
        ),
    }),
    label: () => "Looking at your pin shapes…",
    run: async (a, run) => {
      // A shape is one brand's, so several brands share only the built-in ones.
      const own = run.several ? [] : await listPinShapes(run.brand.creatorId);
      const all = [...own, ...builtInShapes];
      const matches = a.words ? matchShapes(a.words, all) : [];
      return {
        model: {
          ...(a.words && {
            matches: matches.map((s) => `${s.id} | ${s.name}`),
            // Hard rule: with more than one match the person has to choose.
            ambiguous: matches.length > 1,
            ...(matches.length > 1 && {
              mustAsk:
                "More than one shape fits their words. Call ask_user now (the matching shape names as options, plus 'The default look') and stop; propose after they answer.",
            }),
          }),
          yourShapes: own.map(
            (s) => `${s.id} | ${s.name}${s.anchor === "bottom" ? " | stands on its tip" : ""}`,
          ),
          builtIn: builtInShapes.map((s) => `${s.id} | ${s.name}`),
          how:
            "Pass the id as `shape` to propose_pins, propose_hotspot or propose_pin_changes. " +
            "If the person's words clearly name or describe one of the brand's shapes, use it. " +
            "If the person mentioned a look but it could be more than one shape, ask once with ask_user (the option labels are the shape names, plus 'The default look'). " +
            "If they didn't mention how pins look, or the brand has no shapes of its own, don't ask: leave `shape` out (the card lets them choose).",
        },
        detail: own.length
          ? `${plural(own.length, "shape")} of your own`
          : "Only the built-in shapes",
      };
    },
  }),

  defineTool({
    name: "find_pins",
    description:
      "Search the brand's OWN pins (drops) by text, type, status, area and age. Use before editing, deleting or reporting on pins. " +
      "Returns a ref (for show_results, propose_pin_changes, pin_stats) and one line per pin: id | title | type | status | collections.",
    schema: z.object({
      text: z.string().optional().describe("Words in the title or description"),
      type: z.enum(PIN_TYPES).optional(),
      allLayers: z
        .boolean()
        .default(false)
        .describe(
          'true only when the person asks about "all layers"; otherwise the layer they are working in',
        ),
      status: z
        .enum(STATUSES)
        .default("current")
        .describe('"current" = not expired (default); "any" includes expired'),
      where: z
        .string()
        .optional()
        .describe(
          'Limit to an area: "home" for the home area, or a place name. Omit for anywhere.',
        ),
      radiusKm: z
        .number()
        .min(0.1)
        .max(200)
        .optional()
        .describe("With `where` naming a point (address/landmark): pins within this distance"),
      createdInLastDays: z.number().int().min(1).max(3650).optional(),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    label: (a) =>
      `Looking through your ${STATUS_WORD[a.status]}pins${a.text ? ` for “${a.text}”` : ""}…`,
    run: async (a, run) => {
      let area = null;
      if (a.where) {
        if (a.radiusKm) {
          const hit = await geocode(a.where);
          if (!hit) throw new Error(`Couldn't find "${a.where}" on the map.`);
          area = {
            name: `${a.radiusKm} km around ${hit.name}`,
            box: boxAround(hit.lat, hit.lng, a.radiusKm),
          };
        } else {
          area = await resolveArea(run, a.where);
        }
      }
      const { allLayers, ...rest } = a;
      const { items, total } = await findPins(run.owner, {
        ...rest,
        status: a.status as PinStatus | "current" | "any",
        area,
        layerId: run.layerFilter(allLayers),
      });
      const ref = run.addResult({
        kind: "pins",
        title: a.text ? `Your pins matching “${a.text}”` : `Your ${STATUS_WORD[a.status]}pins`,
        items,
      });
      return {
        model: {
          ref,
          total,
          returned: items.length,
          pins: items.map(
            (p) =>
              `${p.id} | ${p.title} | ${p.type} | ${p.status} | ${p.collected} collections | ${p.startDate.slice(0, 10)}→${p.endDate.slice(0, 10)}${gameWords(p.collectGame)}${brandWords(p.brand)}`,
          ),
        },
        detail:
          total > items.length
            ? `Found ${plural(total, "pin")}, showing ${items.length}`
            : `Found ${plural(total, "pin")}`,
      };
    },
  }),

  defineTool({
    name: "find_hotspots",
    description:
      "List the brand's OWN hotspots (areas that drop pins on a schedule). Returns a ref and one line per hotspot: id | name | active/paused | schedule.",
    schema: z.object({
      text: z.string().optional().describe("Words in the hotspot's drop titles"),
      status: z.enum(["active", "paused", "any"]).default("any"),
      allLayers: z
        .boolean()
        .default(false)
        .describe(
          'true only when the person asks about "all layers"; otherwise the layer they are working in',
        ),
      limit: z.number().int().min(1).max(100).default(30),
    }),
    label: () => "Checking your hotspots…",
    run: async (a, run) => {
      const { allLayers, ...rest } = a;
      const items = await findHotspots(run.owner, {
        ...rest,
        layerId: run.layerFilter(allLayers),
      });
      const ref = run.addResult({ kind: "hotspots", title: "Your hotspots", items });
      return {
        model: {
          ref,
          hotspots: items.map(
            (h) =>
              `${h.id} | ${h.title} | ${h.isActive ? "active" : "paused"} | drops every ${h.dropEveryDays}d, each lasts ${h.pinDurationDays}d | ${h.startDate.slice(0, 10)}→${h.endDate.slice(0, 10)} | ${h.drops} drops so far${gameWords(h.collectGame)}${brandWords(h.brand)}`,
          ),
        },
        detail: `Found ${plural(items.length, "hotspot")}`,
      };
    },
  }),

  defineTool({
    name: "find_hunts",
    description:
      "List the brand's OWN treasure hunts, with each spot's number, name and clue. Use before propose_hunt_change or a hunt function (publish, end, copy, delete).",
    schema: z.object({
      text: z.string().optional().describe("Words in the hunt's name"),
      status: z
        .enum(["DRAFT", "PENDING", "LIVE", "ENDED"])
        .optional()
        .describe("Only when the person names one; leave out to see them all"),
      limit: z.number().int().min(1).max(50).default(20),
    }),
    label: () => "Checking your hunts…",
    run: async (a, run) => {
      const status = { DRAFT: "draft", PENDING: "in review", LIVE: "live", ENDED: "ended" };
      let items = await findHunts(run.brand.creatorId, a);
      // None in that status: the person may not know which it is in.
      let note: string | undefined;
      if (!items.length && a.status) {
        const { status: asked, ...rest } = a;
        items = await findHunts(run.brand.creatorId, rest);
        note = `There are no ${status[asked]} hunts like that; these are all the brand's hunts that match.`;
      }
      return {
        model: {
          ...(note && { note }),
          ...(run.options.engine && {
            next: 'To publish one, end it, copy it or delete it: find_actions (e.g. "copy hunt"), then run_action with { id } — the person confirms on a card. To change its name, clues or end date: propose_hunt_change.',
          }),
          hunts: items.map(
            (h) =>
              `${h.id} | ${h.title} | ${status[h.status as keyof typeof status] ?? h.status} | ends ${h.endDate.slice(0, 10)} | ` +
              h.spots.map((s) => `${s.spot}. ${s.title}: ${s.clue ?? "(no clue)"}`).join("; "),
          ),
        },
        detail: `Found ${plural(items.length, "hunt")}`,
      };
    },
  }),

  defineTool({
    name: "find_events",
    description:
      "List the brand's OWN events (its event listings, not web events). Returns a ref and one line per event.",
    schema: z.object({
      when: z.enum(["upcoming", "past", "all"]).default("upcoming"),
      text: z.string().optional(),
      limit: z.number().int().min(1).max(100).default(30),
    }),
    label: (a) => `Checking your ${a.when === "all" ? "" : `${a.when} `}events…`,
    run: async (a, run) => {
      const now = new Date();
      const rows = await db.creatorEvent.findMany({
        where: {
          creatorId: ownerWhere(run.owner),
          ...(a.when === "upcoming" && { endDate: { gte: now } }),
          ...(a.when === "past" && { endDate: { lt: now } }),
          ...(a.text && { title: { contains: a.text, mode: "insensitive" } }),
        },
        orderBy: { startDate: a.when === "past" ? "desc" : "asc" },
        take: a.limit,
        select: {
          id: true,
          title: true,
          startDate: true,
          endDate: true,
          venueName: true,
          address: true,
          latitude: true,
          longitude: true,
          creator: { select: { name: true } },
          _count: { select: { rsvps: true } },
        },
      });
      const items = rows.map((e) => ({
        id: e.id,
        title: e.title,
        startDate: e.startDate.toISOString(),
        endDate: e.endDate.toISOString(),
        venueName: e.venueName,
        address: e.address,
        lat: e.latitude,
        lng: e.longitude,
        rsvps: e._count.rsvps,
        ...brandOf(run.owner, e.creator.name),
      }));
      const ref = run.addResult({
        kind: "events",
        title: `Your ${a.when === "all" ? "" : `${a.when} `}events`,
        items,
      });
      return {
        model: {
          ref,
          events: items.map(
            (e) =>
              `${e.id} | ${e.title} | ${e.startDate.slice(0, 16)}→${e.endDate.slice(0, 16)} | ${e.venueName ?? e.address ?? "online"} | ${e.rsvps} RSVPs${brandWords(e.brand)}`,
          ),
        },
        detail: `Found ${plural(items.length, "event")}`,
      };
    },
  }),

  defineTool({
    name: "find_announcements",
    description:
      "List the brand's OWN announcements (posts to fans). Returns a ref and one line per announcement.",
    schema: z.object({
      text: z.string().optional(),
      limit: z.number().int().min(1).max(100).default(30),
    }),
    label: () => "Checking your announcements…",
    run: async (a, run) => {
      const rows = await db.creatorAnnouncement.findMany({
        where: {
          creatorId: ownerWhere(run.owner),
          ...(a.text && { title: { contains: a.text, mode: "insensitive" } }),
        },
        orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
        take: a.limit,
        select: {
          id: true,
          title: true,
          body: true,
          pinned: true,
          createdAt: true,
          expiresAt: true,
          _count: { select: { comments: true } },
        },
      });
      const items = rows.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body.length > 280 ? `${r.body.slice(0, 280)}…` : r.body,
        pinned: r.pinned,
        createdAt: r.createdAt.toISOString(),
        expiresAt: r.expiresAt?.toISOString() ?? null,
        comments: r._count.comments,
      }));
      const ref = run.addResult({ kind: "announcements", title: "Your announcements", items });
      return {
        model: {
          ref,
          announcements: items.map(
            (r) =>
              `${r.id} | ${r.title}${r.pinned ? " | pinned" : ""} | ${r.createdAt.slice(0, 10)} | ${r.comments} comments`,
          ),
        },
        detail: `Found ${plural(items.length, "announcement")}`,
      };
    },
  }),
];
