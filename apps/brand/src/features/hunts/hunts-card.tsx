"use client";

import {
  BarChart3,
  Copy,
  Flag,
  MoreHorizontal,
  Pencil,
  Plus,
  Puzzle,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";

import { formatDistance } from "@wadzzo/platform/units";
import { HUNT_STATUS_LABEL, HUNT_STATUSES, type HuntStatus } from "@wadzzo/schemas/hunt";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { StatusPill } from "@wadzzo/ui/patterns/status-pill";
import { Button } from "@wadzzo/ui/poster/button";
import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@wadzzo/ui/poster/dropdown-menu";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";
import { ErrorState } from "@wadzzo/ui/poster/error-state";
import { Tabs, TabsList, TabsTrigger } from "@wadzzo/ui/poster/tabs";

import { useHuntBrand } from "./hunt-brand";
import { api } from "~/utils/api";

import { HUNT_CARD } from "./hunt-maker";
import { STATUS_TONE } from "./hunt-status";
import type { HuntView } from "./maker-store";

type Filter = HuntStatus | "ALL";

/**
 * The brand's treasure hunts as a floating card on /pins (docs/hunts), opened by "+ Hunt": make a
 * new one, or open one to edit it on the map.
 */
export function HuntsCard({
  onOpen,
  onClose,
}: {
  /** Open a hunt in the maker card; null for a new one. */
  onOpen: (id: string | null) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const brand = useHuntBrand();
  const list = api.maps.hunt.list.useQuery(brand ? { creatorId: brand.id } : undefined);
  const rows = list.data ?? [];
  const shown = filter === "ALL" ? rows : rows.filter((h) => h.status === filter);
  const newHunt = (
    <Button onClick={() => onOpen(null)}>
      <Plus /> New hunt
    </Button>
  );

  return (
    <section aria-label="Hunts" className={HUNT_CARD}>
      <header className="border-foreground/10 border-b-2 p-3">
        <div className="flex items-center gap-2">
          <Puzzle className="text-primary size-4 shrink-0" aria-hidden />
          <h2 className="font-hud min-w-0 flex-1 truncate text-sm font-semibold">Hunts</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close hunts"
            title="Close"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <p className="text-muted-foreground mt-1 text-xs">
          Make a treasure map. Fans follow it with their camera and get a piece of your cover image
          at every spot.
        </p>
        <div className="mt-3 flex [&_button]:flex-1">{newHunt}</div>
      </header>

      {rows.length > 0 && (
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)} className="shrink-0">
          <TabsList size="sm" className="mx-3 mt-3 flex w-[calc(100%-1.5rem)] overflow-x-auto">
            <TabsTrigger value="ALL">All ({rows.length})</TabsTrigger>
            {HUNT_STATUSES.map((s) => (
              <TabsTrigger key={s} value={s}>
                {HUNT_STATUS_LABEL[s]} ({rows.filter((h) => h.status === s).length})
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        {list.isLoading ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-40 rounded-[1.2rem]" />)
        ) : list.isError ? (
          <ErrorState message="Couldn't load your hunts." onRetry={() => void list.refetch()} />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={Puzzle}
            title={rows.length ? "Nothing here" : "No hunts yet"}
            description={
              rows.length
                ? "No hunts have this status."
                : "Place a start and a few spots on the map, and we draw the treasure map for you."
            }
          />
        ) : (
          shown.map((h) => <HuntItem key={h.id} hunt={h} onOpen={onOpen} />)
        )}
      </div>
    </section>
  );
}

function HuntItem({ hunt: h, onOpen }: { hunt: HuntView; onOpen: (id: string) => void }) {
  const utils = api.useUtils();
  const [open, setOpen] = useState<"delete" | "end" | "stats" | null>(null);
  const options = (message: string) => ({
    onSuccess: () => {
      void utils.maps.hunt.list.invalidate();
      setOpen(null);
      toast.success(message);
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });
  const remove = api.maps.hunt.delete.useMutation(options("Hunt deleted"));
  const end = api.maps.hunt.end.useMutation(options("Hunt ended"));
  const duplicate = api.maps.hunt.duplicate.useMutation({
    onSuccess: (copy) => {
      void utils.maps.hunt.list.invalidate();
      onOpen(copy.id);
    },
    onError: (e) => toast.error(e.message),
  });
  const day = (d: Date | string) => new Date(d).toLocaleDateString();

  return (
    <article className="bg-card border-foreground/10 flex gap-3 rounded-[1.2rem] border-2 p-3">
      <button
        type="button"
        onClick={() => onOpen(h.id)}
        aria-label={`Open ${h.title}`}
        className="bg-surface-2 flex aspect-[354/600] w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl"
      >
        {h.mapImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={h.mapImage} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <Puzzle className="text-muted-foreground size-6" />
        )}
      </button>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-1">
          <h3 className="font-hud min-w-0 flex-1 text-sm leading-snug font-semibold break-words">
            {h.title}
          </h3>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More for ${h.title}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={duplicate.isPending}
                onSelect={() => duplicate.mutate({ id: h.id })}
              >
                <Copy /> Duplicate
              </DropdownMenuItem>
              {h.runs > 0 && (
                <DropdownMenuItem onSelect={() => setOpen("stats")}>
                  <BarChart3 /> How it&apos;s going
                </DropdownMenuItem>
              )}
              {h.status === "LIVE" && (
                <DropdownMenuItem onSelect={() => setOpen("end")}>
                  <Flag /> End hunt
                </DropdownMenuItem>
              )}
              {h.runs === 0 && (
                <DropdownMenuItem className="text-destructive" onSelect={() => setOpen("delete")}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <StatusPill tone={STATUS_TONE[h.status]} className="self-start">
          {HUNT_STATUS_LABEL[h.status]}
        </StatusPill>
        <ul className="text-muted-foreground mt-2 space-y-1 text-xs">
          <li>
            {h.spots.length} spots
            {h.distanceMetres > 0 && ` · ${formatDistance(h.distanceMetres)}`}
          </li>
          <li>
            {day(h.startDate)} to {day(h.endDate)}
          </li>
          {h.runs > 0 && (
            <li>
              {h.runs} {h.runs === 1 ? "fan" : "fans"} joined
            </li>
          )}
          {h.reward && (
            <li>
              Reward: {h.reward.asset.code}, {h.reward.remaining} left
            </li>
          )}
          {h.status === "DRAFT" && h.reviewNote && (
            <li className="tone-warning rounded-md px-2 py-1">Sent back: {h.reviewNote}</li>
          )}
        </ul>
        <Button
          className="mt-auto self-start"
          variant="outline"
          size="sm"
          onClick={() => onOpen(h.id)}
        >
          {h.status === "DRAFT" || h.status === "PENDING" ? (
            <>
              <Pencil /> Edit
            </>
          ) : (
            "Open"
          )}
        </Button>
      </div>

      <ConfirmDialog
        open={open === "delete"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Delete this hunt?"
        description={`“${h.title}” and its spots will be removed.`}
        busy={remove.isPending}
        onConfirm={() => remove.mutate({ id: h.id })}
      />
      <ConfirmDialog
        open={open === "end"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="End this hunt?"
        description="Its spots leave the map now and nobody can finish it any more. Fans keep the pieces and rewards they have. This can't be undone."
        confirmLabel="End hunt"
        busy={end.isPending}
        onConfirm={() => end.mutate({ id: h.id })}
      />
      <Dialog open={open === "stats"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{h.title}</DialogTitle>
            <DialogDescription>How many fans reached each spot.</DialogDescription>
          </DialogHeader>
          {open === "stats" && <Stats id={h.id} />}
        </DialogContent>
      </Dialog>
    </article>
  );
}

function Stats({ id }: { id: string }) {
  const stats = api.maps.hunt.stats.useQuery({ id });
  if (stats.isError) return <ErrorState message={stats.error.message} />;
  if (!stats.data) return <Skeleton className="h-40" />;
  const { started, finished, rewardsClaimed, spots } = stats.data;
  return (
    <div className="space-y-3 text-sm">
      <p>
        {started} joined · {finished} finished · {rewardsClaimed}{" "}
        {rewardsClaimed === 1 ? "reward" : "rewards"} claimed
      </p>
      <ol className="space-y-2">
        {spots.map((s) => (
          <li key={s.position}>
            <div className="flex justify-between gap-3">
              <span className="truncate">
                {s.position}. {s.title}
              </span>
              <span className="tabular-nums">{s.collected}</span>
            </div>
            <div className="bg-surface-2 mt-1 h-2 overflow-hidden rounded-full">
              <div
                className="bg-primary h-full rounded-full"
                style={{ width: `${started ? (s.collected / started) * 100 : 0}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
