// src/agent/run.ts
//
// Everything one agent run owns: its progress steps (shown live), the result
// sets its tools found, and the cards and proposals it will save. One Run per
// job — nothing here is shared between brands or runs.

import { randomUUID } from "crypto";
import { isJobCancelled, setJobProgress } from "@wadzzo/jobs";
import { db } from "../lib/db";
import { logger } from "../lib/logger";
import type {
  AgentBlock,
  AgentStep,
  AnnouncementItem,
  CollectorItem,
  EventItem,
  HotspotItem,
  PinItem,
  PlaceItem,
  ProposedAction,
  ReportBar,
  ReportStat,
} from "@wadzzo/agent-contract";
import type { BrandContext, BrandRef } from "./context";

/** A set of things a tool found, which later tools can show or act on by its ref. */
export type ResultSet =
  | { kind: "places"; title: string; items: PlaceItem[]; area?: string }
  | { kind: "pins"; title: string; items: PinItem[] }
  | { kind: "hotspots"; title: string; items: HotspotItem[] }
  | { kind: "events"; title: string; items: EventItem[] }
  | { kind: "announcements"; title: string; items: AnnouncementItem[] }
  | { kind: "collectors"; title: string; items: CollectorItem[]; total: number }
  | {
      kind: "report";
      title: string;
      stats: ReportStat[];
      bars?: { title: string; items: ReportBar[] };
      note?: string;
    };

export type PendingAction = { id: string; action: ProposedAction; summary: string };

/** What the brand app said about this run, beyond the brand (AgentRunPayload). */
export type RunOptions = {
  /** May use the brand's portal functions (find_actions / run_action): the brand itself chatting. */
  engine: boolean;
  /** An admin of the platform is chatting for the brand: no portal pages to send them to. */
  admin?: boolean;
  /** Every brand an admin is chatting for at once (docs/assistant); empty or left out for one. */
  brands?: BrandRef[];
  /** The portal page the person is on (pathname). */
  page?: string;
  /** The map layer new things go in; null = Regular. */
  layerId?: string | null;
  /** The brand's time zone (IANA), for "ends on …" days. */
  timeZone?: string;
};

/** The person pressed Stop: the run ends without saving an answer (the portal saved "Stopped."). */
export class StoppedError extends Error {
  constructor() {
    super("Stopped by the person");
  }
}

const shortId = () => randomUUID().replace(/-/g, "").slice(0, 10);

export class Run {
  readonly steps: AgentStep[] = [];
  readonly results = new Map<string, ResultSet>();
  readonly blocks: AgentBlock[] = [];
  readonly actions: PendingAction[] = [];
  /** Set when the agent asked a question: the run ends and waits for the answer. */
  asked = false;

  constructor(
    readonly jobId: string,
    readonly brand: BrandContext,
    readonly conversationId: string,
    readonly options: RunOptions = { engine: false },
  ) {}

  /** Ends the run (StoppedError) once the person pressed Stop in the chat. */
  async checkStop(): Promise<void> {
    if (await this.isStopped()) throw new StoppedError();
  }

  isStopped(): Promise<boolean> {
    return isJobCancelled(db, this.jobId);
  }

  /** Whether the chat is for several brands at once. */
  get several(): boolean {
    return (this.options.brands?.length ?? 0) > 1;
  }

  /** Whose things lookups cover: the brand, or every brand the chat is for. */
  get owner(): string | string[] {
    return this.several ? this.options.brands!.map((b) => b.id) : this.brand.creatorId;
  }

  /** Throws for anything that belongs to one brand while the chat is for several. */
  oneBrandOnly(what: string) {
    if (this.several)
      throw new Error(
        `${what} works for one brand at a time. Tell the person to choose just that brand in the brand list at the bottom of the menu, then ask again.`,
      );
  }

  /** The layer lists keep to (docs/layers): its id, null = Regular, undefined = every layer. */
  layerFilter(allLayers: boolean): string | null | undefined {
    // A layer is one brand's, so several brands' things are listed from every layer.
    return allLayers || this.several ? undefined : (this.options.layerId ?? null);
  }

  // ── Progress ───────────────────────────────────────────────────────────

  /** Starts a visible step; finish it with done()/fail(). */
  step(label: string) {
    const step: AgentStep = { id: shortId(), label, status: "running" };
    this.steps.push(step);
    this.publish();
    return {
      done: (detail?: string) => this.finish(step, "done", detail),
      fail: (detail?: string) => this.finish(step, "error", detail),
    };
  }

  private finish(step: AgentStep, status: AgentStep["status"], detail?: string) {
    step.status = status;
    if (detail) step.detail = detail;
    this.publish();
  }

  /** Writes go one after another, so the brand app never sees an older list after a newer one. */
  private writes: Promise<unknown> = Promise.resolve();

  private publish() {
    const steps = this.steps.map((s) => ({ ...s }));
    this.writes = this.writes
      .then(() => setJobProgress(db, this.jobId, { steps }))
      .catch((error: unknown) => logger.warn(`[agent] couldn't save progress: ${String(error)}`));
  }

  /** Waits until every step written so far is saved. */
  flush() {
    return this.writes;
  }

  // ── Results ────────────────────────────────────────────────────────────

  /** Keeps a result set; returns the ref tools and the model use for it. */
  addResult(set: ResultSet): string {
    const ref = `${set.kind}_${shortId()}`;
    this.results.set(ref, set);
    return ref;
  }

  result<K extends ResultSet["kind"]>(ref: string, kind: K): Extract<ResultSet, { kind: K }> {
    const set = this.results.get(ref);
    if (!set) throw new Error(`Unknown ref "${ref}". Use a ref returned by a search or find tool.`);
    if (set.kind !== kind) throw new Error(`Ref "${ref}" holds ${set.kind}, not ${kind}.`);
    return set as Extract<ResultSet, { kind: K }>;
  }

  /** Adds a card for a result set (optionally only some of its items). */
  show(ref: string, title?: string, keys?: string[]): AgentBlock {
    const set = this.results.get(ref);
    if (!set) throw new Error(`Unknown ref "${ref}".`);
    const pick = <T extends { id?: string; key?: string }>(items: T[]) =>
      keys?.length ? items.filter((i) => keys.includes((i.key ?? i.id)!)) : items;

    let block: AgentBlock;
    switch (set.kind) {
      case "places":
        block = {
          kind: "places",
          id: ref,
          title: title ?? set.title,
          items: pick(set.items),
          area: set.area,
        };
        break;
      case "pins":
        block = { kind: "pins", id: ref, title: title ?? set.title, items: pick(set.items) };
        break;
      case "hotspots":
        block = { kind: "hotspots", id: ref, title: title ?? set.title, items: pick(set.items) };
        break;
      case "events":
        block = { kind: "events", id: ref, title: title ?? set.title, items: pick(set.items) };
        break;
      case "announcements":
        block = {
          kind: "announcements",
          id: ref,
          title: title ?? set.title,
          items: pick(set.items),
        };
        break;
      case "collectors":
        block = {
          kind: "collectors",
          id: ref,
          title: title ?? set.title,
          items: set.items,
          total: set.total,
        };
        break;
      case "report":
        block = {
          kind: "report",
          id: ref,
          title: title ?? set.title,
          stats: set.stats,
          bars: set.bars,
          note: set.note,
        };
        break;
    }
    // Showing the same ref twice replaces the earlier card.
    const at = this.blocks.findIndex((b) => b.id === block.id);
    if (at >= 0) this.blocks[at] = block;
    else this.blocks.push(block);
    return block;
  }

  // ── Questions and proposals ───────────────────────────────────────────

  ask(block: Extract<AgentBlock, { kind: "choices" | "pick_on_map" }>) {
    // A page button beside a question confuses: the next step comes after the answer.
    for (let i = this.blocks.length - 1; i >= 0; i--)
      if (this.blocks[i]!.kind === "open_page") this.blocks.splice(i, 1);
    this.blocks.push(block);
    this.asked = true;
  }

  propose(action: ProposedAction, summary: string): PendingAction {
    const pending = { id: `act_${shortId()}`, action, summary };
    this.actions.push(pending);
    return pending;
  }
}
