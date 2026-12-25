"use client";

import {
  ArrowLeft,
  Ban,
  Check,
  Copy,
  Gift,
  ImagePlus,
  Loader2,
  Map as MapIcon,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import { estimateMinutes, pathMetres } from "@wadzzo/geo/hunt-geometry";
import { MINUTES_PER_SPOT, pictureKey } from "@wadzzo/geo/hunt-paper";
import { formatDistance } from "@wadzzo/platform/units";
import {
  HUNT_STATUS_LABEL,
  huntPath,
  huntPicture,
  MAX_CLUE,
  MAX_HUNT_TITLE,
  submitProblems,
  SUGGESTED_HUNT_SPOTS,
} from "@wadzzo/schemas/hunt";
import { cn } from "@wadzzo/ui/lib/cn";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import { StatusPill } from "@wadzzo/ui/patterns/status-pill";
import { Button } from "@wadzzo/ui/poster/button";
import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";
import { ErrorState } from "@wadzzo/ui/poster/error-state";
import { Input } from "@wadzzo/ui/poster/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Textarea } from "@wadzzo/ui/poster/textarea";

import { aiErrorToast } from "~/ui/ai/ai-errors";
import { AiImageButton } from "~/ui/ai/ai-image";
import { AiTextButton } from "~/ui/ai/ai-text";
import { Field, StepFooter, StepProgress } from "~/ui/form-page";

import { PlayerLimit } from "./player-limit";
import { canOpenStep, justOpened, stepNav } from "~/ui/steps";
import { AiCostNote, useAiCost } from "~/ui/ai/shared";
import { Dropzone } from "~/ui/upload/dropzone";
import { useS3Upload } from "~/ui/upload/use-s3-upload";
import { useHuntBrand } from "~/features/hunts/hunt-brand";
import { api } from "~/utils/api";

import { STATUS_TONE } from "./hunt-status";
import { HUNT_STEPS, huntStepProblems } from "./hunt-steps";
import { newDraft, spotName, toDraft, toInput, useHuntMaker, type HuntView } from "./maker-store";
import { firstTool, useMakerTool } from "./maker-tool";
import { PaperPreview, paperJpeg } from "./paper-canvas";
import { PuzzlePreview } from "./puzzle-preview";
import type { RewardChoice } from "./reward-item";
import { RewardUpload } from "./reward-upload";

/** For a date and time box: local time, to the minute. */
const toBox = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** How the hunt card talks to the map it is open on (/pins, docs/hunts). */
export type HuntCardActions = {
  /** Close the card (the X). */
  onClose: () => void;
  /** Back to the list of hunts (the arrow). */
  onList: () => void;
  /** Open another hunt in the card (a copy just made). */
  onOpen: (id: string) => void;
};

/** The frame every hunt card has: the same as a pin's card on the map. */
export const HUNT_CARD =
  "bg-card border-foreground/10 relative flex max-h-full w-full flex-col overflow-hidden rounded-[1.2rem] border-2 shadow-lg lg:w-[380px]";

/**
 * The hunt maker as a floating card on /pins (docs/hunts): a new hunt (no `id`) or one that is
 * saved already. Its start, spots and drawings are placed on the map around it.
 */
export function HuntMaker({ id, ...actions }: { id?: string } & HuntCardActions) {
  const hunt = api.maps.hunt.get.useQuery(
    { id: id! },
    // Loaded once, fresh: what is typed here must never be replaced by a refetch.
    { enabled: !!id, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false },
  );
  const page = useId();
  const ready = useHuntMaker((s) => s.page === page);
  const { data } = hunt;
  // A new hunt is the acting brand's (an admin on Admin › All maps), else the signed-in brand's.
  const brandId = useHuntBrand()?.id;
  useEffect(() => {
    if (ready || (id && !data)) return;
    const { open } = useHuntMaker.getState();
    const draft = data ? toDraft(data) : newDraft();
    const meta = data ? metaOf(data) : ({ status: "DRAFT", creatorId: brandId } as const);
    open(draft, meta, page);
    useMakerTool.getState().setTool(firstTool(draft, meta.status));
  }, [ready, id, data, page, brandId]);
  // The map stops showing the hunt when the card goes.
  useEffect(() => () => useHuntMaker.setState({ page: null }), []);

  if (hunt.isError)
    return (
      <section aria-label="Hunt" className={cn(HUNT_CARD, "p-4")}>
        <ErrorState
          message={`Couldn't open this hunt. ${hunt.error.message}`}
          onRetry={() => void hunt.refetch()}
        />
        <Button variant="ghost" className="mt-2 self-center" onClick={actions.onList}>
          <ArrowLeft /> Your hunts
        </Button>
      </section>
    );
  return ready ? (
    <Maker {...actions} />
  ) : (
    <section aria-label="Hunt" aria-busy className={cn(HUNT_CARD, "gap-3 p-4")}>
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-64 w-full" />
    </section>
  );
}

const metaOf = (h: HuntView) => ({
  id: h.id,
  creatorId: h.creatorId,
  updatedAt: new Date(h.updatedAt),
  status: h.status,
  reviewNote: h.reviewNote,
});

function Maker({ onClose, onList, onOpen }: HuntCardActions) {
  const { draft, meta, clean } = useHuntMaker();
  const { edit, saved } = useHuntMaker.getState();
  const live = meta.status === "LIVE";
  const ended = meta.status === "ENDED";
  const locked = live || ended;
  const [tab, setTab] = useState("map");
  // A saved hunt has every step done: all of them open.
  const [reached, setReached] = useState(() =>
    useHuntMaker.getState().meta.id ? "reward" : "map",
  );
  /** Steps where Next was pressed with something missing: their problems show. */
  const [tried, setTried] = useState<string[]>([]);
  const [rewardChoice, setRewardChoice] = useState<RewardChoice>(() =>
    useHuntMaker.getState().draft.reward ? "store" : "none",
  );
  const step = stepNav(HUNT_STEPS, tab);
  const stepProblems = locked ? [] : huntStepProblems(draft, tab, rewardChoice);
  // The last step has no Next: its problems show straight away.
  const showProblems = (tried.includes(tab) || step.isLast) && stepProblems.length > 0;
  const rewardProblems = locked ? [] : huntStepProblems(draft, "reward", rewardChoice);
  // Problems a box shows under itself aren't repeated in the list at the top.
  // ("Create the item first": the upload form right below says what to do.)
  const SHOWN_IN_THEIR_BOX = [
    "Add a title",
    "The end must be after the start",
    "Pick an item",
    "Create the item first",
  ];
  const listed = stepProblems.filter((p) => !SHOWN_IN_THEIR_BOX.includes(p));
  const body = useRef<HTMLDivElement>(null);
  // When the open step was opened: a double-click on Next must not press the button under it.
  const openedAt = useRef<number | null>(null);
  const settled = () => !justOpened(openedAt.current, Date.now());
  const openStep = (id: string) => {
    openedAt.current = Date.now();
    setTab(id);
    setReached((r) => (canOpenStep(HUNT_STEPS, r, id) ? r : id));
    body.current?.scrollTo({ top: 0 });
  };
  const next = () => {
    if (!step.next) return;
    if (stepProblems.length) {
      setTried((t) => (t.includes(tab) ? t : [...t, tab]));
      body.current?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    openStep(step.next);
  };
  /** Where the brand asked to go with unsaved changes: asked first. */
  const [leaving, setLeaving] = useState<"list" | "close" | null>(null);
  const leave = (to: "list" | "close") => {
    if (rewardBusy) return void toast("Wait until the reward item is made.");
    if (clean) return to === "list" ? onList() : onClose();
    setLeaving(to);
  };
  const utils = api.useUtils();
  const upload = useS3Upload("imageUploader");
  const [drawing, setDrawing] = useState(false);
  const onError = (e: { message: string }) => toast.error(e.message);
  const save = api.maps.hunt.save.useMutation({ onError });
  const submit = api.maps.hunt.submit.useMutation({ onError });
  const duplicate = api.maps.hunt.duplicate.useMutation({
    onError,
    onSuccess: (h) => {
      void utils.maps.hunt.list.invalidate();
      toast.success("Copied. This is the new draft.");
      onOpen(h.id);
    },
  });

  // A reward item being made (wallet signing): nothing may leave or change the hunt meanwhile.
  const [rewardBusy, setRewardBusy] = useState(false);
  const busy = drawing || save.isPending || submit.isPending || duplicate.isPending || rewardBusy;

  const input = useMemo(() => toInput(draft, {}), [draft]);
  const picture = useMemo(() => huntPicture(input), [input]);
  const datesWrong = draft.endDate <= draft.startDate;
  const problems = [
    ...(draft.title.trim() ? [] : ["Give the hunt a title"]),
    ...(datesWrong ? ["Pick an end after the start"] : []),
    ...submitProblems(input),
  ];
  const mapReady =
    !!draft.mapImage &&
    !!picture &&
    draft.pictureOf === pictureKey(picture) &&
    !!draft.title.trim();
  const canDraw = !!picture && draft.spots.length > 1 && !!draft.title.trim();
  const metres = pathMetres(huntPath(input));

  // The browser's own "leave this page?" for unsaved work.
  useEffect(() => {
    if (clean) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [clean]);

  /** Saves what is in the maker now. Errors are shown by the mutation. */
  const persist = async () => {
    const sent = useHuntMaker.getState();
    const h = await save.mutateAsync(toInput(sent.draft, sent.meta));
    saved(sent.draft, {
      id: h.id,
      status: h.status,
      updatedAt: new Date(h.updatedAt),
      spotIds: h.spots.map((s) => s.id),
    });
    void utils.maps.hunt.list.invalidate();
    // Spots are pins: they show on the brand's own map.
    void utils.maps.pin.getMyPins.invalidate();
    // A new hunt has an address now; a reload opens it again.
    if (!sent.meta.id) window.history.replaceState(null, "", `/pins?hunt=${h.id}`);
    return h.id;
  };

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      toast.success(done);
    } catch {
      // already shown
    }
  };
  const createMap = async () => {
    if (!picture) return;
    setDrawing(true);
    try {
      const { url } = await upload.upload(await paperJpeg(picture));
      edit({ mapImage: url, pictureOf: pictureKey(picture) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the map");
      return setDrawing(false);
    }
    await run(persist, "Map created and saved");
    setDrawing(false);
  };
  const send = () =>
    run(async () => {
      const id =
        useHuntMaker.getState().clean && meta.id && meta.status === "DRAFT"
          ? meta.id
          : await persist();
      const h = await submit.mutateAsync({ id });
      useHuntMaker.setState((s) => ({ meta: { ...s.meta, ...metaOf(h) } }));
      void utils.maps.hunt.list.invalidate();
    }, "Published. Fans see the hunt from its start date.");

  return (
    <section aria-label="Hunt" className={HUNT_CARD}>
      <header className="border-foreground/10 flex items-center gap-1.5 border-b-2 p-2.5">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to your hunts"
          title="Your hunts"
          onClick={() => leave("list")}
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="font-hud truncate text-sm font-semibold">
            {draft.title.trim() || "New hunt"}
          </h2>
          <p className="text-muted-foreground truncate text-xs">
            {draft.spots.length} {draft.spots.length === 1 ? "spot" : "spots"}
            {metres > 0 &&
              ` · ${formatDistance(metres)} · about ${
                estimateMinutes(metres) + draft.spots.length * MINUTES_PER_SPOT
              } min`}
          </p>
        </div>
        <StatusPill tone={STATUS_TONE[meta.status]}>{HUNT_STATUS_LABEL[meta.status]}</StatusPill>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close the hunt"
          title="Close"
          onClick={() => leave("close")}
        >
          <X />
        </Button>
      </header>

      {meta.status === "DRAFT" && meta.reviewNote && (
        <p className="tone-warning px-4 py-2 text-sm">Sent back: {meta.reviewNote}</p>
      )}
      {locked && (
        <p className="tone-info px-4 py-2 text-sm">
          {live
            ? "Fans are playing this hunt, so only its clues, description and end date can change. Duplicate it to change anything else."
            : "This hunt has ended. Duplicate it to run it again."}
        </p>
      )}

      <div
        ref={body}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3"
        data-step={tab}
      >
        {showProblems && listed.length > 0 && (
          <ul
            role="alert"
            className="border-destructive/40 bg-destructive/5 text-destructive mb-3 space-y-0.5 rounded-xl border-2 px-3 py-2 text-xs"
          >
            {listed.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className={cn("space-y-3", tab !== "map" && "hidden")}>
          <PaperPreview
            picture={picture}
            title={draft.title.trim()}
            className="mx-auto max-w-64 lg:max-w-72"
          />
          <p className="text-muted-foreground text-center text-xs">
            {`Tap the map to place each spot. Spot 1 is where fans begin and the last one is the end. This is the map fans get. ${SUGGESTED_HUNT_SPOTS.from} to ${SUGGESTED_HUNT_SPOTS.to} spots works best.`}
          </p>
        </div>
        <div className={cn("space-y-4", tab !== "details" && "hidden")}>
          <DetailsTab
            locked={locked}
            ended={ended}
            datesWrong={datesWrong}
            nameError={showProblems && !draft.title.trim() ? "Add a title" : undefined}
          />
        </div>
        <div className={cn("space-y-3", tab !== "spots" && "hidden")}>
          <SpotsTab locked={locked} ended={ended} />
        </div>
        <div className={cn(tab !== "reward" && "hidden")}>
          <RewardTab
            locked={locked}
            choice={rewardChoice}
            onChoice={setRewardChoice}
            busy={rewardBusy}
            onBusy={setRewardBusy}
          />
        </div>
      </div>

      <footer className="border-foreground/10 border-t-2">
        {step.isLast && (
          <div className="space-y-2 px-3 pt-3">
            {!locked && (
              <p
                className={cn("text-xs", mapReady ? "text-success" : "text-muted-foreground")}
                aria-live="polite"
              >
                {mapReady ? (
                  <span className="inline-flex items-center gap-1">
                    <Check className="size-3.5" /> The map is made and up to date.
                  </span>
                ) : draft.mapImage ? (
                  "You changed the map since it was made. Create it again."
                ) : canDraw ? (
                  "Ready. Create the map to see what is left to do."
                ) : draft.spots.length > 1 ? (
                  "Name the hunt under Details, then create the map."
                ) : (
                  "Place at least 2 spots, then create the map."
                )}
              </p>
            )}
            {!locked && mapReady && problems.length > 0 && (
              <ul className="text-muted-foreground list-disc pl-4 text-xs">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            {meta.status === "PENDING" && (
              <p className="text-muted-foreground text-xs">
                Waiting for review. Publish it to make it live now.
              </p>
            )}
          </div>
        )}
        <StepFooter
          isFirst={step.isFirst}
          isLast={step.isLast}
          onBack={() => !rewardBusy && step.prev && openStep(step.prev)}
          onNext={next}
          // A saved hunt can be saved from any step.
          saveOnEveryStep={!!meta.id}
          progress={
            <StepProgress
              steps={HUNT_STEPS}
              current={tab}
              reached={reached}
              onOpen={(id) => !rewardBusy && openStep(id)}
            />
          }
          actions={
            <>
              {!ended && (
                <Button
                  variant="outline"
                  disabled={busy || clean || datesWrong}
                  onClick={() => void run(persist, "Saved")}
                >
                  {save.isPending && !drawing && <Loader2 className="animate-spin" />}
                  {live ? "Save changes" : "Save draft"}
                </Button>
              )}
              {step.isLast && (
                <>
                  {locked ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => duplicate.mutate({ id: meta.id! })}
                    >
                      {duplicate.isPending ? <Loader2 className="animate-spin" /> : <Copy />}{" "}
                      Duplicate
                    </Button>
                  ) : mapReady ? (
                    <Button
                      disabled={busy || problems.length > 0 || rewardProblems.length > 0}
                      onClick={() => settled() && void send()}
                    >
                      {submit.isPending && <Loader2 className="animate-spin" />} Publish
                    </Button>
                  ) : (
                    <Button
                      disabled={busy || !canDraw || datesWrong}
                      onClick={() => settled() && void createMap()}
                    >
                      {drawing ? <Loader2 className="animate-spin" /> : <MapIcon />}
                      {drawing ? "Creating the map…" : "Create map"}
                    </Button>
                  )}
                </>
              )}
            </>
          }
        />
      </footer>

      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(o) => !o && setLeaving(null)}
        title="Leave without saving?"
        description="Your changes to this hunt will be lost."
        confirmLabel="Leave"
        onConfirm={() => (leaving === "list" ? onList() : onClose())}
      />
    </section>
  );
}

function DetailsTab({
  locked,
  ended,
  datesWrong,
  nameError,
}: {
  locked: boolean;
  ended: boolean;
  datesWrong: boolean;
  /** Shown once Next was pressed without a name. */
  nameError?: string;
}) {
  const draft = useHuntMaker((s) => s.draft);
  const { edit } = useHuntMaker.getState();
  // What the AI knows when it writes the name or description.
  const aiContext = {
    name: draft.title,
    description: draft.description,
    spots: draft.spots
      .map((s, i) => `${i + 1}. ${s.title || "Spot"}${s.clue ? ` (${s.clue})` : ""}`)
      .join("; "),
  };
  return (
    <>
      <Field
        label="Title"
        htmlFor="hunt-title"
        required
        error={nameError}
        hint={`Written on the map. ${MAX_HUNT_TITLE - draft.title.length} characters left.`}
        action={
          !locked && (
            <AiTextButton
              form="hunt"
              field="title"
              maxChars={MAX_HUNT_TITLE}
              value={draft.title}
              context={aiContext}
              onChange={(t) => edit({ title: t.slice(0, MAX_HUNT_TITLE) })}
            />
          )
        }
      >
        <Input
          id="hunt-title"
          value={draft.title}
          maxLength={MAX_HUNT_TITLE}
          disabled={locked}
          placeholder="The Lost Harbour"
          onChange={(e) => edit({ title: e.target.value })}
        />
      </Field>
      <Field
        label="Description"
        htmlFor="hunt-description"
        action={
          !ended && (
            <AiTextButton
              form="hunt"
              field="description"
              maxChars={2000}
              value={draft.description}
              context={aiContext}
              onChange={(t) => edit({ description: t })}
            />
          )
        }
      >
        <Textarea
          id="hunt-description"
          rows={3}
          value={draft.description}
          maxLength={2000}
          disabled={ended}
          placeholder="What the hunt is about and what fans will see on the way"
          onChange={(e) => edit({ description: e.target.value })}
        />
      </Field>
      {/* One box: drop a picture, then it shows as the puzzle fans build, with Replace on top. */}
      <Field
        label="Cover image"
        required
        action={
          !locked && (
            <AiImageButton
              form="hunt"
              aspect="wide"
              className="h-7 px-2.5 text-xs"
              label="Generate"
              suggestedPrompt={[
                draft.title && `A picture for the treasure hunt "${draft.title}".`,
                draft.description,
                "Colourful and full of detail, so it makes a good jigsaw puzzle. No text.",
              ]
                .filter(Boolean)
                .join(" ")}
              onImage={(url) => edit({ coverImage: url })}
            />
          )
        }
        hint="The middle of your image becomes a puzzle, one piece for each spot. Fans get a piece at every spot they find."
      >
        {draft.coverImage ? (
          <div className="relative">
            <PuzzlePreview cover={draft.coverImage} pieces={draft.spots.length} />
            {!locked && (
              <div className="absolute top-2 right-2 flex items-center gap-1.5 [&_button]:h-8 [&_button]:rounded-full [&_button]:px-3 [&_button]:text-xs [&_button]:shadow-sm">
                <Dropzone
                  endpoint="imageUploader"
                  shape="button"
                  icon={<ImagePlus className="size-3.5" />}
                  label="Replace"
                  value={draft.coverImage}
                  onChange={(url) => url && edit({ coverImage: url })}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="bg-card w-8"
                  aria-label="Remove the cover image"
                  title="Remove"
                  onClick={() => edit({ coverImage: null })}
                >
                  <Trash2 />
                </Button>
              </div>
            )}
          </div>
        ) : (
          <Dropzone
            endpoint="imageUploader"
            shape="wide"
            disabled={locked}
            value={undefined}
            onChange={(url) => edit({ coverImage: url ?? null })}
            label="Drop the hunt's cover image"
          />
        )}
      </Field>
      <Field
        label="Spot order"
        optional={false}
        hint={
          draft.order === "ANY"
            ? "Fans can collect the spots in any order they like."
            : "Each spot opens once fans have collected the one before it."
        }
      >
        <fieldset disabled={locked}>
          <Segmented
            label="Spot order"
            className="flex w-full [&>button]:flex-1"
            value={draft.order}
            onChange={(order) => !locked && edit({ order })}
            options={[
              { id: "ORDERED", label: "In order (1 → 2 → 3)" },
              { id: "ANY", label: "Any order" },
            ]}
          />
        </fieldset>
      </Field>
      <div className="space-y-4">
        <Field label="Starts" htmlFor="hunt-start" required>
          <Input
            id="hunt-start"
            type="datetime-local"
            disabled={locked}
            value={toBox(draft.startDate)}
            onChange={(e) => e.target.value && edit({ startDate: new Date(e.target.value) })}
          />
        </Field>
        <Field
          label="Ends"
          htmlFor="hunt-end"
          required
          error={datesWrong ? "The end must be after the start." : undefined}
        >
          <Input
            id="hunt-end"
            type="datetime-local"
            disabled={ended}
            value={toBox(draft.endDate)}
            onChange={(e) => e.target.value && edit({ endDate: new Date(e.target.value) })}
          />
        </Field>
      </div>
      <PlayerLimit
        value={draft.maxPlayers}
        onChange={(maxPlayers) => edit({ maxPlayers })}
        disabled={ended}
      />
    </>
  );
}

function SpotsTab({ locked, ended }: { locked: boolean; ended: boolean }) {
  const { draft, meta, picked } = useHuntMaker();
  const { edit, editSpot, pick } = useHuntMaker.getState();
  const cost = useAiCost(["hunt.assist"]);
  const assist = api.maps.hunt.assist.useMutation({
    onMutate: () => cost.start(),
    onError: (e) => {
      cost.reset();
      aiErrorToast(e);
    },
    onSuccess: (r) => {
      // Only fills what is empty: nothing the brand wrote is replaced.
      const now = useHuntMaker.getState().draft;
      if (!now.title.trim()) edit({ title: r.title });
      if (!now.description.trim()) edit({ description: r.description });
      now.spots.forEach((s, i) => {
        if (!s.clue.trim() && r.clues[i]) editSpot(s.key, { clue: r.clues[i].slice(0, MAX_CLUE) });
      });
      cost.done();
    },
  });

  if (!draft.spots.length)
    return (
      <p className="text-muted-foreground p-4 text-center text-sm">
        Add spots on the map first. Each one gets a name, an image and a clue.
      </p>
    );
  return (
    <>
      {!locked && (
        <div className="flex items-center gap-2">
          <p className="text-muted-foreground flex-1 text-xs">
            A clue says what to look for at the spot. Fans see it in the camera view.
          </p>
          <AiCostNote target={cost.target} done="Written by ✦ Assist. Check it reads right." />
          <Button
            size="sm"
            variant="outline"
            disabled={assist.isPending}
            onClick={() =>
              assist.mutate({
                creatorId: meta.creatorId,
                title: draft.title.trim() || undefined,
                spots: toInput(draft, {}).spots.map(({ title, lat, lng }) => ({ title, lat, lng })),
              })
            }
          >
            {assist.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Write empty
            ones
          </Button>
        </div>
      )}
      <ol className="space-y-3">
        {draft.spots.map((s, i) => (
          <li
            key={s.key}
            onFocus={() => pick({ kind: "spot", index: i })}
            className={cn(
              "border-foreground/10 space-y-2 rounded-xl border-2 p-3",
              picked?.kind === "spot" && picked.index === i && "border-primary",
            )}
          >
            <div className="flex items-center gap-2">
              <span className="font-hud bg-surface-2 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold">
                {i + 1}
              </span>
              <Input
                aria-label={`Name of spot ${i + 1}`}
                value={s.title}
                maxLength={120}
                disabled={locked}
                placeholder={spotName(i)}
                onChange={(e) => editSpot(s.key, { title: e.target.value })}
              />
            </div>
            <div className="flex gap-2">
              <Dropzone
                endpoint="imageUploader"
                shape="circle"
                className="shrink-0"
                disabled={locked}
                removable={!locked}
                value={s.image ?? undefined}
                onChange={(url) => editSpot(s.key, { image: url ?? null })}
                label={`Image for spot ${i + 1}`}
              />
              <Textarea
                aria-label={`Clue for spot ${i + 1}`}
                className="min-h-28 flex-1"
                value={s.clue}
                maxLength={MAX_CLUE}
                disabled={ended}
                placeholder="Find the clock that always runs late"
                onChange={(e) => editSpot(s.key, { clue: e.target.value })}
              />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

const REWARD_CHOICES: {
  id: RewardChoice;
  label: string;
  hint: string;
  icon: typeof Gift;
}[] = [
  {
    id: "none",
    label: "No reward",
    hint: "Fans finish the puzzle. Nothing to claim.",
    icon: Ban,
  },
  {
    id: "store",
    label: "An item from your store",
    hint: "Fans who finish claim one of your items to their wallet.",
    icon: Gift,
  },
  {
    id: "upload",
    label: "Upload new",
    hint: "An image, video, audio or 3D file becomes a new item for finishers.",
    icon: Upload,
  },
];

function RewardTab({
  locked,
  choice,
  onChoice,
  busy,
  onBusy,
}: {
  locked: boolean;
  choice: RewardChoice;
  onChoice: (c: RewardChoice) => void;
  /** A reward item is being made: the choices hold still. */
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const r = useHuntMaker((s) => s.draft.reward);
  const title = useHuntMaker((s) => s.draft.title);
  const { edit } = useHuntMaker.getState();
  const brand = useHuntBrand();
  const assets = api.maps.hunt.rewardItems.useQuery(brand ? { creatorId: brand.id } : undefined);
  const items = assets.data ?? [];
  // Copies the picked item may ever have (null = no cap): no more fans than that can claim it.
  const copies = (r && items.find((a) => a.id === r.assetId)?.limit) ?? null;
  const maxClaims = Math.min(100_000, copies ?? 100_000);
  const pick = (c: RewardChoice) => {
    if (locked || busy) return;
    onChoice(c);
    // The store choice keeps a picked item; the others start without one.
    if (c !== "store") edit({ reward: null });
  };
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Reward for finishing" className="grid gap-2">
        {REWARD_CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={choice === c.id}
            disabled={locked || busy}
            onClick={() => pick(c.id)}
            className={cn(
              "flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-colors disabled:opacity-60",
              choice === c.id
                ? "border-primary bg-primary/5"
                : "border-foreground/10 hover:border-foreground/25",
            )}
          >
            <c.icon
              className={cn(
                "mt-0.5 size-4 shrink-0",
                choice === c.id ? "text-primary" : "text-muted-foreground",
              )}
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{c.label}</span>
              <span className="text-muted-foreground block text-xs">{c.hint}</span>
            </span>
          </button>
        ))}
      </div>

      {choice === "store" && (
        <>
          {!assets.isLoading && !items.length ? (
            <p className="text-muted-foreground text-xs">
              You have no items yet. Choose <strong>Upload new</strong>, or{" "}
              <Link href="/stores" className="underline">
                create one in Stores
              </Link>
              .
            </p>
          ) : (
            <Field
              label="Item"
              htmlFor="reward-item"
              required
              error={r ? undefined : "Pick an item"}
            >
              <Select
                value={r ? String(r.assetId) : ""}
                disabled={locked}
                onValueChange={(v) => {
                  const copies = items.find((a) => a.id === Number(v))?.limit ?? null;
                  const want = r?.limit ?? 100;
                  edit({
                    reward: {
                      assetId: Number(v),
                      limit: copies == null ? want : Math.min(want, copies),
                    },
                  });
                }}
              >
                <SelectTrigger id="reward-item">
                  <SelectValue placeholder="Pick an item" />
                </SelectTrigger>
                <SelectContent>
                  {items.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      {a.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {r && (
            <Field
              label="How many fans can claim it"
              htmlFor="reward-limit"
              required
              hint={
                copies == null ? undefined : `This item has ${copies} copies, so up to ${copies}.`
              }
            >
              <Input
                id="reward-limit"
                type="number"
                min={1}
                max={maxClaims}
                disabled={locked}
                value={r.limit}
                onChange={(e) =>
                  edit({
                    reward: {
                      ...r,
                      limit: Math.min(
                        maxClaims,
                        Math.max(1, Math.floor(Number(e.target.value)) || 1),
                      ),
                    },
                  })
                }
              />
            </Field>
          )}
        </>
      )}

      {choice === "upload" && !locked && (
        <RewardUpload
          huntTitle={title}
          onBusyChange={onBusy}
          onCreated={(assetId, limit) => {
            edit({ reward: { assetId, limit } });
            onChoice("store");
          }}
        />
      )}
    </div>
  );
}
