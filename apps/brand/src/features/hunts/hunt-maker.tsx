"use client";

import { ArrowLeft, Check, Copy, Gift, Loader2, Map as MapIcon, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import toast from "react-hot-toast";

import { estimateMinutes, pathMetres } from "@wadzzo/geo/hunt-geometry";
import { MINUTES_PER_SPOT, pictureKey } from "@wadzzo/geo/hunt-paper";
import { formatDistance } from "@wadzzo/platform/units";
import {
  HUNT_MODE_LABEL,
  HUNT_MODES,
  HUNT_STATUS_LABEL,
  huntPath,
  huntPicture,
  MAX_CLUE,
  MAX_HUNT_TITLE,
  submitProblems,
  SUGGESTED_HUNT_SPOTS,
} from "@wadzzo/schemas/hunt";
import { Label } from "@wadzzo/ui/components/label";
import { Switch } from "@wadzzo/ui/components/switch";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@wadzzo/ui/poster/tabs";
import { Textarea } from "@wadzzo/ui/poster/textarea";

import { aiErrorToast } from "~/ui/ai/ai-errors";
import { AiCostNote, useAiCost } from "~/ui/ai/shared";
import { Dropzone } from "~/ui/upload/dropzone";
import { useS3Upload } from "~/ui/upload/use-s3-upload";
import { api } from "~/utils/api";

import { STATUS_TONE } from "./hunt-status";
import { SpotLook } from "./spot-look";
import { newDraft, spotName, toDraft, toInput, useHuntMaker, type HuntView } from "./maker-store";
import { firstTool, useMakerTool } from "./maker-tool";
import { PaperPreview, paperJpeg } from "./paper-canvas";
import { PuzzlePreview } from "./puzzle-preview";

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
  useEffect(() => {
    if (ready || (id && !data)) return;
    const { open } = useHuntMaker.getState();
    const draft = data ? toDraft(data) : newDraft();
    const meta = data ? metaOf(data) : ({ status: "DRAFT" } as const);
    open(draft, meta, page);
    useMakerTool.getState().setTool(firstTool(draft, meta.status));
  }, [ready, id, data, page]);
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
  const [tab, setTab] = useState("map");
  /** Where the brand asked to go with unsaved changes: asked first. */
  const [leaving, setLeaving] = useState<"list" | "close" | null>(null);
  const leave = (to: "list" | "close") =>
    clean ? (to === "list" ? onList() : onClose()) : setLeaving(to);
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

  const live = meta.status === "LIVE";
  const ended = meta.status === "ENDED";
  const locked = live || ended;
  const busy = drawing || save.isPending || submit.isPending || duplicate.isPending;

  const input = useMemo(() => toInput(draft, {}), [draft]);
  const picture = useMemo(() => huntPicture(input), [input]);
  const datesWrong = draft.endDate <= draft.startDate;
  const problems = [
    ...(draft.title.trim() ? [] : ["Give the hunt a name"]),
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
    }, "Sent for review. Fans see the hunt once it's approved.");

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
                estimateMinutes(metres, draft.mode) + draft.spots.length * MINUTES_PER_SPOT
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

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-3 mt-3 shrink-0">
          <TabsTrigger value="map">Map</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="spots">Spots</TabsTrigger>
          <TabsTrigger value="reward">Reward</TabsTrigger>
        </TabsList>

        <TabsContent value="map" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <PaperPreview
            picture={picture}
            title={draft.title.trim()}
            className="mx-auto max-w-64 lg:max-w-72"
          />
          <p className="text-muted-foreground text-center text-xs">
            {`This is the map fans get. ${SUGGESTED_HUNT_SPOTS.from} to ${SUGGESTED_HUNT_SPOTS.to} spots works best.`}
          </p>
        </TabsContent>

        <TabsContent value="details" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
          <DetailsTab locked={locked} ended={ended} datesWrong={datesWrong} />
        </TabsContent>

        <TabsContent value="spots" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <SpotsTab locked={locked} ended={ended} />
        </TabsContent>

        <TabsContent value="reward" className="min-h-0 flex-1 overflow-y-auto p-3">
          <RewardTab locked={locked} />
        </TabsContent>
      </Tabs>

      <footer className="border-foreground/10 space-y-2 border-t-2 p-3">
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
            ) : draft.start && draft.spots.length > 1 ? (
              "Name the hunt under Details, then create the map."
            ) : (
              "Place the start and at least 2 spots, then create the map."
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
            In review. Saving a change takes it back to a draft.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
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
          {locked ? (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => duplicate.mutate({ id: meta.id! })}
            >
              {duplicate.isPending ? <Loader2 className="animate-spin" /> : <Copy />} Duplicate
            </Button>
          ) : mapReady ? (
            <Button
              className="flex-1"
              disabled={busy || problems.length > 0 || (meta.status === "PENDING" && clean)}
              onClick={() => void send()}
            >
              {submit.isPending && <Loader2 className="animate-spin" />} Send for review
            </Button>
          ) : (
            <Button
              className="flex-1"
              disabled={busy || !canDraw || datesWrong}
              onClick={() => void createMap()}
            >
              {drawing ? <Loader2 className="animate-spin" /> : <MapIcon />}
              {drawing ? "Creating the map…" : "Create map"}
            </Button>
          )}
        </div>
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
}: {
  locked: boolean;
  ended: boolean;
  datesWrong: boolean;
}) {
  const draft = useHuntMaker((s) => s.draft);
  const { edit } = useHuntMaker.getState();
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="hunt-title">Name</Label>
        <Input
          id="hunt-title"
          value={draft.title}
          maxLength={MAX_HUNT_TITLE}
          disabled={locked}
          placeholder="The Lost Harbour"
          onChange={(e) => edit({ title: e.target.value })}
        />
        <p className="text-muted-foreground text-xs">
          Written on the map. {MAX_HUNT_TITLE - draft.title.length} characters left.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="hunt-description">Description</Label>
        <Textarea
          id="hunt-description"
          rows={3}
          value={draft.description}
          maxLength={2000}
          disabled={ended}
          placeholder="What the hunt is about and what fans will see on the way"
          onChange={(e) => edit({ description: e.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label>Cover image</Label>
        <Dropzone
          endpoint="imageUploader"
          shape="wide"
          disabled={locked}
          removable={!locked}
          value={draft.coverImage ?? undefined}
          onChange={(url) => edit({ coverImage: url ?? null })}
          label="Drop the hunt's cover image"
        />
        <PuzzlePreview cover={draft.coverImage} pieces={draft.spots.length} />
        <p className="text-muted-foreground text-xs">
          The middle of your image becomes a puzzle, one piece for each spot. Fans get a piece at
          every spot they find.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label>Getting around</Label>
        <fieldset disabled={locked}>
          <Segmented
            label="Getting around"
            value={draft.mode}
            onChange={(mode) => !locked && edit({ mode })}
            options={HUNT_MODES.map((m) => ({ id: m, label: HUNT_MODE_LABEL[m] }))}
          />
        </fieldset>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="hunt-start">Starts</Label>
          <Input
            id="hunt-start"
            type="datetime-local"
            disabled={locked}
            value={toBox(draft.startDate)}
            onChange={(e) => e.target.value && edit({ startDate: new Date(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="hunt-end">Ends</Label>
          <Input
            id="hunt-end"
            type="datetime-local"
            disabled={ended}
            aria-invalid={datesWrong}
            value={toBox(draft.endDate)}
            onChange={(e) => e.target.value && edit({ endDate: new Date(e.target.value) })}
          />
        </div>
      </div>
      {datesWrong && <p className="text-destructive text-xs">The end must be after the start.</p>}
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
                mode: draft.mode,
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
            {!locked && <SpotLook spot={s} position={i + 1} creatorId={meta.creatorId} />}
          </li>
        ))}
      </ol>
    </>
  );
}

function RewardTab({ locked }: { locked: boolean }) {
  const r = useHuntMaker((s) => s.draft.reward);
  const { edit } = useHuntMaker.getState();
  const assets = api.fan.asset.myAssets.useQuery();
  const items = assets.data?.shopAsset ?? [];
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <Switch
          id="hunt-reward"
          checked={r !== null}
          disabled={locked || (!items.length && r === null)}
          onCheckedChange={(on) =>
            edit({ reward: on && items[0] ? { assetId: items[0].id, limit: 100 } : null })
          }
        />
        <div>
          <Label htmlFor="hunt-reward" className="flex items-center gap-1 text-sm">
            <Gift className="size-3.5" /> Reward for finishing
          </Label>
          <p className="text-muted-foreground text-xs">
            Fans who complete the puzzle can claim one of your items to their wallet.
          </p>
          {!assets.isLoading && !items.length && (
            <p className="text-muted-foreground mt-1 text-xs">
              You have no items yet.{" "}
              <Link href="/stores" className="underline">
                Create one in Stores
              </Link>{" "}
              to offer a reward.
            </p>
          )}
        </div>
      </div>
      {r && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="reward-item">Item</Label>
            <Select
              value={String(r.assetId)}
              disabled={locked}
              onValueChange={(v) => edit({ reward: { ...r, assetId: Number(v) } })}
            >
              <SelectTrigger id="reward-item">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reward-limit">How many fans can claim it</Label>
            <Input
              id="reward-limit"
              type="number"
              min={1}
              max={100_000}
              disabled={locked}
              value={r.limit}
              onChange={(e) =>
                edit({
                  reward: {
                    ...r,
                    limit: Math.min(100_000, Math.max(1, Math.floor(Number(e.target.value)) || 1)),
                  },
                })
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
