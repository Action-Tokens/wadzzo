"use client";

import { AlertTriangle, Check, CircleSlash, ClipboardCheck, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";

import { Button } from "@wadzzo/ui/poster/button";
import { Progress } from "@wadzzo/ui/components/progress";
import type {
  ActionEdits,
  AgentBlock,
  HuntChanges,
  NamedRef,
  PinDefaults,
  PinLookChoice,
  ProposedAction,
} from "@wadzzo/agent-contract";
import { collectGameLabel } from "@wadzzo/ar-core/ar/games";
import { pictureKey } from "@wadzzo/geo/hunt-paper";
import { cn } from "@wadzzo/ui/lib/cn";
import { MAX_COPIES } from "~/store/admin-brands";
import { api } from "~/utils/api";

import { paperJpeg } from "~/features/hunts/paper-canvas";
import { useS3Upload } from "~/ui/upload/use-s3-upload";

import { LayerNote } from "~/features/pins/layers/layer-field";
import { useSelectedLayer } from "~/features/pins/layers/selected-layer";

import type { ActionState } from "../use-agent-chat";
import { missingFields } from "./action-fields";
import { cardValues, sendable, walletInput } from "./guided";
import { useGuided } from "./guided-store";
import { GuidedSummary, GuidedTranscript } from "./guided-transcript";
import { Card, ShortList, day, dayTime } from "./card-kit";
import {
  huntCardMissing,
  huntCardPicture,
  huntCardStart,
  renamedHuntPicture,
  type HuntCardDraft,
} from "./hunt-card";
import { HuntChangeFields, HuntFields } from "./hunt-proposal";
import {
  afterSigning,
  signedKey,
  walletFor,
  walletStepLabel,
  walletTitle,
  type WalletReport,
} from "./wallet-report";
import { useWalletRunners } from "./wallet-runners";
import { LookChip, PinLookRow } from "./pin-look-row";
import {
  ANNOUNCEMENT_FIELDS,
  DraftFields,
  EVENT_FIELDS,
  GameRow,
  HOTSPOT_FIELDS,
  PinSettings,
  PlacePicker,
} from "./proposal-forms";

type Proposal = Extract<AgentBlock, { kind: "proposal" }>;

const DESTRUCTIVE: ProposedAction["type"][] = ["hide_pins", "delete_event", "delete_announcement"];

/** What can be made once for each of several brands (the server's rule too). */
const ONE_PER_BRAND: ProposedAction["type"][] = [
  "create_pins",
  "create_hotspot",
  "create_event",
  "create_announcement",
];

/** A change the agent prepared. Nothing happens until the person confirms here. */
export function ProposalCard({
  block,
  creatorId,
  brandCount = 1,
  state,
  busy,
  cancelling,
  onConfirm,
  onFinishInBrowser,
  onCancel,
}: {
  block: Proposal;
  /** The brand the chat acts for (an admin's pick); omitted for the signed-in brand. */
  creatorId?: string;
  /** How many brands an admin has picked: what is made is made once for each. */
  brandCount?: number;
  state: ActionState | undefined;
  /** Confirming right now. */
  busy: boolean;
  cancelling: boolean;
  onConfirm: (edits?: ActionEdits) => Promise<boolean>;
  /** A wallet change run here: report it (docs/assistant); false when it couldn't be saved. */
  onFinishInBrowser: (report: WalletReport) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { action } = block;
  const status = state?.status ?? "pending";
  const open = status === "pending";
  const locked = !open || busy || cancelling;

  // Editable parts of the proposal.
  const [keep, setKeep] = useState<Set<string>>(
    () => new Set(action.type === "create_pins" ? action.items.map((i) => i.key) : []),
  );
  const [defaults, setDefaults] = useState<PinDefaults | null>(
    action.type === "create_pins" ? action.defaults : null,
  );
  const initialDraft = useMemo(
    () =>
      (action.type === "create_event"
        ? action.event
        : action.type === "create_announcement"
          ? action.announcement
          : action.type === "create_hotspot"
            ? action.hotspot
            : action.type === "create_hunt"
              ? huntCardStart(action.hunt)
              : action.type === "update_hunt"
                ? action.changes
                : null) as Record<string, unknown> | null,
    [action],
  );
  // A card already confirmed shows what it held then (a reload would show the AI's version).
  const [draft, setDraft] = useState(
    () =>
      (state?.result?.card?.draft ? { ...initialDraft, ...state.result.card.draft } : null) ??
      initialDraft,
  );
  // A portal change is asked as questions (docs/assistant, "Guided questions"); the card is
  // its summary once they're done. Its input: the AI's values with the brand's answers on top.
  const guidedOn = action.type === "run_action" && Boolean(action.fields?.length);
  const guided = useGuided((s) => s.byAction[block.actionId]);
  const guidedStep = useGuided((s) => s.step);
  const runInput = action.type === "run_action" ? action.input : undefined;
  const runFields = action.type === "run_action" ? action.fields : undefined;
  const actionInput = useMemo<Record<string, unknown>>(
    () =>
      action.type !== "run_action"
        ? {}
        : sendable(
            runFields ?? [],
            { ...cardValues(runInput), ...(guided?.answers ?? {}) },
            cardValues(runInput),
          ),
    [action.type, runInput, runFields, guided],
  );
  // A change the brand's wallet signs runs here, with the form's own routine.
  const wallet = useWalletRunners();
  // Signed and made, but not yet saved to the chat: never sign (and make it) again.
  const [signed, setSigned] = useState<WalletReport | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(localStorage.getItem(signedKey(block.actionId)) ?? "null") as WalletReport;
    } catch {
      return null;
    }
  });
  const [signing, setSigning] = useState(false);
  const walletLabel =
    walletStepLabel(wallet.step) ?? (signing ? "Saving…" : afterSigning(signed).label);
  // New drops go in the layer the brand is in on the map (docs/layers).
  const layerId = useSelectedLayer((s) => s.id);
  const layerLead =
    action.type === "create_pins"
      ? keep.size === 1
        ? "This pin goes in layer"
        : "These pins go in layer"
      : action.type === "create_hotspot"
        ? "This hotspot goes in layer"
        : null;

  const destructive =
    DESTRUCTIVE.includes(action.type) ||
    (action.type === "hotspot_state" && action.op === "delete") ||
    (action.type === "run_action" && action.action.danger);
  // A hunt: what still stops Create, and drawing its paper map before it is sent.
  const huntMissing =
    action.type === "create_hunt" && draft ? huntCardMissing(draft as HuntCardDraft) : [];
  // A portal change: the boxes it still needs (a picture to upload, most often).
  const boxesMissing =
    action.type === "run_action" && action.fields?.length
      ? missingFields(action.fields, actionInput).map((l) => `Add ${l.toLowerCase()}`)
      : [];
  const stillToDo = [...huntMissing, ...boxesMissing];
  const upload = useS3Upload("imageUploader");
  const utils = api.useUtils();
  const [drawing, setDrawing] = useState(false);

  // The brand's wallet signs here; an admin's for a brand is paid by the platform on the server.
  const payer = walletFor(action.type === "run_action" && action.action.wallet, creatorId);
  const several = brandCount > 1;
  const notForSeveral = !several
    ? null
    : !ONE_PER_BRAND.includes(action.type)
      ? "This is for one brand only. Choose just that brand in the menu, then confirm."
      : brandCount > MAX_COPIES
        ? `${brandCount} brands are selected. Choose up to ${MAX_COPIES} to make this for them all.`
        : null;
  const oneLabel =
    action.type === "run_action"
      ? (payer.label ?? "Confirm")
      : action.type === "create_hunt"
        ? "Create hunt"
        : action.type === "create_pins"
          ? `Create ${keep.size} pin${keep.size === 1 ? "" : "s"}`
          : action.type === "hide_pins"
            ? `Delete ${action.pins.length} pin${action.pins.length === 1 ? "" : "s"}`
            : action.type === "hotspot_state"
              ? {
                  pause: "Pause hotspot",
                  resume: "Resume hotspot",
                  delete: "Delete hotspot",
                }[action.op]
              : action.type.startsWith("delete_")
                ? "Delete"
                : action.type.startsWith("create_")
                  ? action.type === "create_announcement"
                    ? "Post"
                    : "Create"
                  : "Save changes";
  const confirmLabel =
    several && !notForSeveral ? `${oneLabel} for ${brandCount} brands` : oneLabel;

  const confirm = async () => {
    if (action.type === "run_action" && payer.signs) {
      if (signing) return;
      const run = wallet.runners[action.action.id];
      if (!run) {
        toast.error("This one can't be signed from the chat yet. Open its page instead.");
        return;
      }
      const key = signedKey(block.actionId);
      setSigning(true);
      try {
        let report = signed;
        if (afterSigning(signed).step === "sign") {
          const input = walletInput(runFields ?? [], action.input, actionInput);
          report = await run(input);
          if (report.ok) {
            setSigned(report);
            localStorage.setItem(key, JSON.stringify(report));
          }
        }
        if (report && (await onFinishInBrowser(report)) && report.ok) {
          setSigned(null);
          localStorage.removeItem(key);
        }
      } finally {
        setSigning(false);
      }
      return;
    }
    const edits: ActionEdits = {};
    if (action.type === "create_pins") {
      edits.keep = [...keep];
      edits.defaults = defaults ?? undefined;
    }
    if (draft) edits.draft = draft;
    if (action.type === "run_action" && action.fields?.length) edits.input = actionInput;
    const renamed =
      action.type === "update_hunt" && typeof draft?.title === "string" ? draft.title.trim() : null;
    if (action.type === "update_hunt" && renamed && renamed !== action.hunt.title) {
      // A new name is written on the paper map: draw it again from the saved hunt.
      setDrawing(true);
      try {
        const h = await utils.maps.hunt.get.fetch({ id: action.hunt.id });
        const picture = renamedHuntPicture(h, renamed);
        if (picture) {
          const { url } = await upload.upload(await paperJpeg(picture));
          edits.draft = { ...draft, title: renamed, mapImage: url, pictureOf: pictureKey(picture) };
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Couldn't draw the map");
        return;
      } finally {
        setDrawing(false);
      }
    }
    if (action.type === "create_hunt" && draft) {
      // The paper map fans get, drawn here like the hunt maker does, then sent with the hunt.
      const card = draft as HuntCardDraft;
      setDrawing(true);
      try {
        const picture = huntCardPicture(action.hunt, card);
        const { url } = await upload.upload(await paperJpeg(picture));
        edits.draft = {
          ...card,
          title: card.title.trim(),
          mapImage: url,
          pictureOf: pictureKey(picture),
        };
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Couldn't draw the map");
        return;
      } finally {
        setDrawing(false);
      }
    }
    void onConfirm(edits);
  };

  const transcript =
    guidedOn && guided && action.type === "run_action" ? (
      <GuidedTranscript fields={action.fields ?? []} state={guided} values={actionInput} />
    ) : null;
  // Still asking: the questions and answers so far; the question itself is in the dock.
  if (guidedOn && open && !guided?.done)
    return (
      transcript ?? (
        <p className="text-muted-foreground text-xs">
          A few questions about “{block.summary}” next.
        </p>
      )
    );

  return (
    <>
      {transcript}
      <Card
        icon={ClipboardCheck}
        title={walletTitle(block.summary, creatorId)}
        className={cn(open && "border-primary/40 ring-primary/15 ring-1")}
      >
        <Body
          action={action}
          creatorId={creatorId}
          builtinOnly={several}
          keep={keep}
          setKeep={setKeep}
          defaults={defaults}
          setDefaults={setDefaults}
          draft={draft}
          setDraft={setDraft}
          actionInput={actionInput}
          locked={locked || drawing || walletLabel !== null}
          created={status === "done"}
          onEdit={
            guidedOn && open
              ? (key) => guidedStep(block.actionId, { type: "edit", key })
              : undefined
          }
        />

        {open && stillToDo.length > 0 && (
          <p className="text-muted-foreground px-3 pt-2 text-xs">
            Still to do: {stillToDo.join(" · ")}
          </p>
        )}

        {open && notForSeveral && (
          <p role="alert" className="text-warning px-3 pt-2 text-xs">
            {notForSeveral}
          </p>
        )}

        {open && layerLead && !several && (
          <div className="px-3 pt-2">
            <LayerNote
              layerId={layerId}
              creatorId={creatorId}
              lead={layerLead}
              regular={
                action.type === "create_pins"
                  ? "These pins go in Regular drops"
                  : "This hotspot goes in Regular drops"
              }
            />
          </div>
        )}

        <footer className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          {status === "pending" && (
            <>
              <Button
                size="sm"
                variant={destructive ? "destructive" : "default"}
                onClick={() => void confirm()}
                disabled={
                  busy ||
                  notForSeveral !== null ||
                  cancelling ||
                  drawing ||
                  signing ||
                  (walletLabel !== null && afterSigning(signed).step === "sign") ||
                  (stillToDo.length > 0 && afterSigning(signed).step === "sign") ||
                  (action.type === "create_pins" && keep.size === 0)
                }
              >
                {busy || drawing || signing || wallet.step !== "idle" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Check />
                )}{" "}
                {drawing ? "Drawing the map…" : (walletLabel ?? confirmLabel)}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={onCancel}
                // Made but not saved: cancelling would hide an item that exists.
                disabled={busy || cancelling || walletLabel !== null}
              >
                {cancelling && <Loader2 className="animate-spin" />}{" "}
                {cancelling ? "Cancelling…" : "Cancel"}
              </Button>
              {state?.result?.message && (
                <p className="text-destructive w-full text-xs">{state.result.message}</p>
              )}
            </>
          )}
          {status === "running" && (
            <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
              <Loader2 className="size-3.5 animate-spin" /> Working on it…
            </span>
          )}
          {status === "done" && (
            <div className="w-full space-y-2">
              <span className="text-success inline-flex items-center gap-1.5 text-xs font-medium">
                <Check className="size-3.5" /> {state?.result?.message ?? "Done"}
              </span>
              {state?.result?.pinJobId && (
                <PinJobProgress jobId={state.result.pinJobIds ?? state.result.pinJobId} />
              )}
            </div>
          )}
          {status === "cancelled" && (
            <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
              <CircleSlash className="size-3.5" /> Cancelled
            </span>
          )}
          {status === "failed" && (
            <span className="text-destructive inline-flex items-center gap-1.5 text-xs">
              <AlertTriangle className="size-3.5" />{" "}
              {state?.result?.message ?? "This change couldn't be made."}
            </span>
          )}
        </footer>
      </Card>
    </>
  );
}

function Body({
  action,
  creatorId,
  builtinOnly,
  keep,
  setKeep,
  defaults,
  setDefaults,
  draft,
  setDraft,
  actionInput,
  locked,
  created,
  onEdit,
}: {
  action: ProposedAction;
  creatorId?: string;
  /** For several brands: only the pin shapes every brand has. */
  builtinOnly: boolean;
  keep: Set<string>;
  setKeep: (k: Set<string>) => void;
  defaults: PinDefaults | null;
  setDefaults: (d: PinDefaults) => void;
  draft: Record<string, unknown> | null;
  setDraft: (d: Record<string, unknown>) => void;
  actionInput: Record<string, unknown>;
  locked: boolean;
  /** The change was made (a hunt's map preview turns into the real thing). */
  created: boolean;
  /** "Change" on a summary row: the chat asks that question again. */
  onEdit?: (key: string) => void;
}) {
  switch (action.type) {
    case "create_pins":
      return (
        <>
          <PinSettings
            value={defaults!}
            onChange={setDefaults}
            disabled={locked}
            hasEvents={action.items.some((i) => i.kind === "event")}
          />
          <PinLookRow
            creatorId={creatorId}
            builtinOnly={builtinOnly}
            value={defaults!.look}
            onChange={(look) => setDefaults({ ...defaults!, look })}
            autoCollect={defaults!.autoCollect}
            pinImage={action.items.find((i) => i.image)?.image}
            disabled={locked}
          />
          <PlacePicker items={action.items} keep={keep} onChange={setKeep} disabled={locked} />
        </>
      );
    case "create_event":
      return (
        <DraftFields fields={EVENT_FIELDS} value={draft!} onChange={setDraft} disabled={locked} />
      );
    case "create_announcement":
      return (
        <DraftFields
          fields={ANNOUNCEMENT_FIELDS}
          value={draft!}
          onChange={setDraft}
          disabled={locked}
        />
      );
    case "create_hotspot":
      return (
        <>
          <p className="text-muted-foreground px-3 pt-2 text-xs">
            A circle around {draft?.lat?.toString().slice(0, 7)},{" "}
            {draft?.lng?.toString().slice(0, 8)} that drops new pins on a schedule.
          </p>
          <DraftFields
            fields={HOTSPOT_FIELDS}
            value={draft!}
            onChange={setDraft}
            disabled={locked}
          />
          {!draft?.autoCollect && (
            <GameRow
              className="px-3 pb-2.5"
              value={draft?.collectGame as string | null | undefined}
              onChange={(collectGame) => setDraft({ ...draft!, collectGame })}
              disabled={locked}
            />
          )}
          <PinLookRow
            creatorId={creatorId}
            builtinOnly={builtinOnly}
            value={draft?.look as PinLookChoice | undefined}
            onChange={(look) => setDraft({ ...draft!, look })}
            autoCollect={Boolean(draft?.autoCollect)}
            disabled={locked}
          />
        </>
      );
    case "update_hunt":
      return (
        <HuntChangeFields
          value={draft as HuntChanges}
          onChange={(c) => setDraft(c)}
          disabled={locked}
        />
      );
    case "create_hunt":
      return (
        <HuntFields
          hunt={action.hunt}
          value={draft as HuntCardDraft}
          onChange={(d) => setDraft(d)}
          disabled={locked}
          created={created}
        />
      );
    case "update_pins":
      return (
        <>
          <Changes changes={action.changes} creatorId={creatorId} />
          <Names items={action.pins} />
        </>
      );
    case "hide_pins":
      return (
        <>
          <p className="text-muted-foreground px-3 pt-2 text-xs">
            Deleted pins disappear from the map for fans. Their collection history stays in your
            reports.
          </p>
          <Names items={action.pins} />
        </>
      );
    case "update_hotspot":
      return <Changes changes={action.changes} creatorId={creatorId} />;
    case "update_event":
      return <Changes changes={action.changes} />;
    case "update_announcement":
      return <Changes changes={action.changes} />;
    case "hotspot_state":
      return action.op === "delete" ? (
        <p className="text-muted-foreground px-3 pt-2 text-xs">
          The hotspot stops dropping pins and its live drops are removed.
        </p>
      ) : null;
    case "delete_event":
    case "delete_announcement":
      return <p className="text-muted-foreground px-3 pt-2 text-xs">This can&rsquo;t be undone.</p>;
    case "run_action":
      return action.fields?.length ? (
        <GuidedSummary
          fields={action.fields}
          values={actionInput}
          onEdit={locked ? undefined : onEdit}
        />
      ) : (
        <InputRows input={action.input} />
      );
    case "create_trail":
    case "update_trail":
      return (
        <p className="text-muted-foreground px-3 pt-2 text-xs">
          Trails are now hunts. Make one under Drops › Hunts.
        </p>
      );
  }
}

/** "priceUSD" → "Price USD". */
const words = (key: string) =>
  key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());

/** A value in plain words, never raw JSON. */
function plain(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number" || typeof value === "string") return String(value);
  if (Array.isArray(value)) return value.length === 1 ? "1 item" : `${value.length} items`;
  return null;
}

/** What an assistant change will set, as label/value rows (ids left out). */
function InputRows({ input }: { input: unknown }) {
  if (!input || typeof input !== "object") return null;
  const rows = Object.entries(input as Record<string, unknown>)
    .filter(([k]) => k !== "id" && !k.endsWith("Id"))
    .flatMap(([k, v]) => {
      const text = plain(v);
      return text === null ? [] : [{ label: words(k), text }];
    });
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 pt-2 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd className="min-w-0 truncate font-medium">{r.text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Names({ items }: { items: NamedRef[] }) {
  return (
    <ShortList
      items={items}
      initial={4}
      empty=""
      render={(p) => (
        <li key={p.id} className="truncate px-3 py-1.5 text-sm">
          {p.title}
        </li>
      )}
    />
  );
}

const LABEL: Record<string, string> = {
  title: "Title",
  description: "Description",
  body: "Message",
  startDate: "Starts",
  endDate: "Ends",
  link: "Link",
  image: "Image",
  collectionLimit: "Collection limit",
  autoCollect: "Auto-collect",
  collectGame: "Collect game",
  look: "Pin shape",
  dropEveryDays: "Drop every",
  pinDurationDays: "Each drop lasts",
  venueName: "Venue",
  address: "Address",
  capacity: "Capacity",
  pinned: "Pinned",
  ctaLabel: "Button text",
  ctaUrl: "Button link",
  expiresAt: "Hide after",
};

function show(key: string, value: unknown): string {
  if (key === "collectGame") return value ? collectGameLabel(value as string) : "No game";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) return dayTime(value);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return day(value);
  if (key === "dropEveryDays" || key === "pinDurationDays") return `${String(value)} days`;
  return String(value);
}

function Changes({ changes, creatorId }: { changes: Record<string, unknown>; creatorId?: string }) {
  const rows = Object.entries(changes).filter(
    ([k, v]) => v !== undefined && k !== "lat" && k !== "lng",
  );
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b px-3 py-2 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{LABEL[k] ?? k}</dt>
          <dd className="truncate font-medium">
            {k === "look" ? (
              <LookChip look={v as PinLookChoice} creatorId={creatorId} />
            ) : (
              show(k, v)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Live progress of a confirmed bulk pin creation (one job per brand). */
function PinJobProgress({ jobId }: { jobId: string | string[] }) {
  const utils = api.useUtils();
  const job = api.agent.pinJob.useQuery(
    { jobId },
    {
      refetchInterval: (q) =>
        q.state.data?.status === "completed" || q.state.data?.status === "failed" ? false : 1500,
    },
  );
  const finished = job.data?.status === "completed" || job.data?.status === "failed";
  useEffect(() => {
    if (finished) void utils.maps.pin.invalidate();
  }, [finished, utils]);

  if (!job.data) return null;
  const { total, completed, failed, status, error } = job.data;
  return (
    <div className="space-y-1">
      <Progress value={total ? (completed / total) * 100 : 0} className="h-1.5" />
      <p className="text-muted-foreground text-[11px]">
        {status === "completed"
          ? `All ${total} pins are on the map.`
          : status === "failed"
            ? `${completed} of ${total} created${failed.length ? ` — couldn't create: ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? "…" : ""}` : error ? ` — ${error}` : ""}.`
            : completed === 0
              ? `Getting place details and tags for ${total} pins…`
              : `Creating pins… ${completed} of ${total}`}
      </p>
    </div>
  );
}
