"use client";

import { Check, Flag, Loader2, Puzzle, Undo2 } from "lucide-react";
import { useState } from "react";
import { Marker } from "react-map-gl/mapbox";
import toast from "react-hot-toast";

import { huntBounds } from "@wadzzo/geo/hunt-geometry";
import { formatDistance } from "@wadzzo/platform/units";
import { HUNT_MODE_LABEL } from "@wadzzo/schemas/hunt";
import { Label } from "@wadzzo/ui/components/label";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";
import { PageBody, PageHeader } from "@wadzzo/ui/poster/page-header";
import { Textarea } from "@wadzzo/ui/poster/textarea";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";

import { BaseMap } from "~/components/map-kit/base-map";
import { HuntLines } from "~/features/hunts/maker-map";
import type { HuntView } from "~/features/hunts/maker-store";
import { PuzzlePreview } from "~/features/hunts/puzzle-preview";
import { api } from "~/utils/api";

/**
 * Admin › Hunt review (docs/hunts): the real map with the exact spots, the clues, the cover and
 * the paper map, then Approve (fans see it) or Send back with a note (it returns as a draft).
 */
export default function HuntReviewPage() {
  const queue = api.maps.hunt.reviewQueue.useQuery();
  const rows = queue.data ?? [];
  return (
    <PageBody wide>
      <PageHeader
        eyebrow="Admin"
        title="Hunt review"
        description="Check that each spot is safe and open to everyone, and that the words and pictures are fine."
      />
      <div className="mt-6 space-y-4">
        {queue.isLoading ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-72 rounded-[1.4rem]" />)
        ) : queue.isError ? (
          <p className="text-destructive text-sm">{queue.error.message}</p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Puzzle}
            title="Nothing to review"
            description="Hunts brands send for review show up here."
          />
        ) : (
          rows.map((t) => <ReviewItem key={t.id} hunt={t} />)
        )}
      </div>
    </PageBody>
  );
}

function ReviewItem({ hunt: t }: { hunt: HuntView }) {
  const utils = api.useUtils();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const done = (msg: string) => () => {
    void utils.maps.hunt.reviewQueue.invalidate();
    setRejecting(false);
    toast.success(msg);
  };
  const approve = api.maps.hunt.approve.useMutation({
    onSuccess: done(`“${t.title}” is live`),
    onError: (e) => toast.error(e.message),
  });
  const reject = api.maps.hunt.reject.useMutation({
    onSuccess: done("Sent back to the brand"),
    onError: (e) => toast.error(e.message),
  });
  const box = huntBounds([...(t.map?.start ? [t.map.start] : []), ...t.spots], t.path);
  const day = (d: Date | string) => new Date(d).toLocaleDateString();

  return (
    <article className="bg-card border-foreground/10 grid overflow-hidden rounded-[1.4rem] border-2 lg:grid-cols-[1fr_440px]">
      <div className="h-72 lg:h-auto lg:min-h-[34rem]">
        <BaseMap
          controlsPosition="bottom-right"
          initialViewState={
            box
              ? {
                  bounds: [box.minLng, box.minLat, box.maxLng, box.maxLat],
                  fitBoundsOptions: { padding: 56, maxZoom: 17 },
                }
              : undefined
          }
        >
          <HuntLines sections={t.path} />
          {t.map?.start && (
            <Marker latitude={t.map.start.lat} longitude={t.map.start.lng}>
              <span
                className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-[#1d64c8] text-white shadow"
                title="Start"
              >
                <Flag className="size-3.5" />
              </span>
            </Marker>
          )}
          {t.spots.map((s) => (
            <Marker key={s.position} latitude={s.lat} longitude={s.lng}>
              <span
                className="font-hud flex size-7 items-center justify-center rounded-full border-2 border-white bg-[#b3261e] text-xs font-bold text-white shadow"
                title={s.title}
              >
                {s.position}
              </span>
            </Marker>
          ))}
        </BaseMap>
      </div>
      <div className="flex flex-col p-4">
        <p className="text-muted-foreground text-xs">{t.creator.name}</p>
        <h3 className="font-hud text-lg font-semibold">{t.title}</h3>
        <p className="text-muted-foreground text-xs">
          {HUNT_MODE_LABEL[t.mode]} · {t.spots.length} spots · {formatDistance(t.distanceMetres)} ·{" "}
          {day(t.startDate)} to {day(t.endDate)}
        </p>
        {t.description && <p className="mt-2 text-sm">{t.description}</p>}
        <div className="mt-3 flex gap-3">
          {t.mapImage && (
            <a href={t.mapImage} target="_blank" rel="noreferrer" className="w-28 shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={t.mapImage} alt="The treasure map" className="w-full rounded-lg" />
            </a>
          )}
          <PuzzlePreview cover={t.coverImage} pieces={t.spots.length} className="self-start" />
        </div>
        <ol className="mt-3 max-h-56 space-y-2 overflow-y-auto text-sm">
          {t.spots.map((s) => (
            <li key={s.position} className="flex gap-2">
              <span className="text-muted-foreground w-5 text-right tabular-nums">
                {s.position}.
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{s.title}</span>
                <span className="text-muted-foreground block">{s.clue}</span>
              </span>
              {s.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.image} alt="" className="size-10 rounded-lg object-cover" />
              )}
            </li>
          ))}
        </ol>
        {t.reward && (
          <p className="text-muted-foreground mt-2 text-xs">
            Reward for finishing: {t.reward.asset.code}, for {t.reward.limit}{" "}
            {t.reward.limit === 1 ? "fan" : "fans"}
          </p>
        )}
        <div className="mt-auto flex gap-2 pt-4">
          <Button
            className="flex-1"
            disabled={approve.isPending}
            onClick={() => approve.mutate({ id: t.id })}
          >
            {approve.isPending ? <Loader2 className="animate-spin" /> : <Check />} Approve
          </Button>
          <Button variant="outline" onClick={() => setRejecting(true)}>
            <Undo2 /> Send back
          </Button>
        </div>
      </div>

      <Dialog open={rejecting} onOpenChange={setRejecting}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send back</DialogTitle>
            <DialogDescription>
              “{t.title}” goes back to the brand as a draft with your note.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={`note-${t.id}`}>What should they fix?</Label>
            <Textarea
              id={`note-${t.id}`}
              rows={3}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejecting(false)}>
              Cancel
            </Button>
            <Button
              disabled={!note.trim() || reject.isPending}
              onClick={() => reject.mutate({ id: t.id, note })}
            >
              Send back
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  );
}
