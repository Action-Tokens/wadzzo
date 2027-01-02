"use client";

import {
  CalendarSearch,
  ExternalLink,
  Loader2,
  MapPin,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import toast from "react-hot-toast";

import { Label } from "@wadzzo/ui/components/label";
import { Button } from "@wadzzo/ui/poster/button";
import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";
import { Input } from "@wadzzo/ui/poster/input";
import { PageBody, PageHeader } from "@wadzzo/ui/poster/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Avatar } from "@wadzzo/ui/patterns/person";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { StatusPill } from "@wadzzo/ui/patterns/status-pill";

import { MapPicker } from "~/components/map-kit/map-picker";
import { BrandPicker } from "~/features/admin/brand-picker";
import { PlatformFilter } from "~/features/admin/platform-filter";
import { AiCostNote } from "~/ui/ai/shared";
import { api, type RouterOutputs } from "~/utils/api";

/**
 * Admin › Event finder (docs/event-finder/README.md): daily event searches for a brand and an
 * area. Every day, at the chosen hour in the area's time zone, the worker finds upcoming events
 * (Gemini with Google Search), places each exactly at its venue (Google Maps), and drops a live
 * event pin for the brand for each new one: no review, never the same event twice.
 */

type Watch = RouterOutputs["admin"]["eventFinder"]["list"][number];
type RunSummary = {
  at: string;
  found: number;
  placed: number;
  outside: number;
  duplicates: number;
  overLimit: number;
  pinned: number;
  pins: { title: string; startDate: string; endDate: string; venue?: string }[];
  error?: string;
};

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Chicago";
const hourLabel = (h: number) =>
  new Date(Date.UTC(2026, 0, 1, h)).toLocaleTimeString("en-US", {
    hour: "numeric",
    timeZone: "UTC",
  });
const when = (at: Date | string, tz: string) =>
  new Date(at).toLocaleString("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });

export default function EventFinderPage() {
  const [platformId, setPlatformId] = useState<string | undefined>();
  const [editing, setEditing] = useState<Watch | "new" | null>(null);
  const list = api.admin.eventFinder.list.useQuery({ platformId });
  const rows = list.data ?? [];

  return (
    <PageBody wide>
      <PageHeader
        eyebrow="Admin"
        title="Auto event pins"
        description="Every day, finds upcoming events in an area and drops live event pins for a brand, exactly at each venue. The same event is never pinned twice."
        actions={
          <div className="flex flex-col gap-2 sm:flex-row">
            <PlatformFilter value={platformId} onChange={setPlatformId} />
            <Button onClick={() => setEditing("new")}>
              <Plus /> New event search
            </Button>
          </div>
        }
      />
      <div className="mt-6 space-y-4">
        {list.isLoading ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-44 rounded-[1.4rem]" />)
        ) : list.isError ? (
          <p className="text-destructive text-sm">{list.error.message}</p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CalendarSearch}
            title="No event searches yet"
            description="Pick a brand and an area; every morning new events there become the brand's pins."
          />
        ) : (
          rows.map((w) => <WatchCard key={w.id} watch={w} onEdit={() => setEditing(w)} />)
        )}
      </div>
      {editing && (
        <WatchDialog
          watch={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </PageBody>
  );
}

function WatchCard({ watch: w, onEdit }: { watch: Watch; onEdit: () => void }) {
  const utils = api.useUtils();
  const [showPins, setShowPins] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const summary = w.lastRunSummary as RunSummary | null;
  const refresh = () => {
    void utils.admin.eventFinder.list.invalidate();
    void utils.admin.eventFinder.found.invalidate({ id: w.id });
  };

  const setActive = api.admin.eventFinder.setActive.useMutation({
    onSuccess: (_d, v) => {
      refresh();
      toast.success(v.active ? "Resumed: it runs again shortly" : "Paused");
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = api.admin.eventFinder.remove.useMutation({
    onSuccess: () => {
      refresh();
      setDeleting(false);
      toast.success("Event search deleted. Pins it dropped stay until their events end.");
    },
    onError: (e) => toast.error(e.message),
  });
  const runNow = api.admin.eventFinder.runNow.useMutation();
  const [running, setRunning] = useState(false);
  /** The run just finished here, for its cost coin (and its success toast's title). */
  const [lastRun, setLastRun] = useState<{ jobId: string; done?: string } | null>(null);

  /** Start a run, then check on it every few seconds until it's done (at most 10 minutes). */
  async function run() {
    setRunning(true);
    setLastRun(null);
    try {
      const { jobId } = await runNow.mutateAsync({ id: w.id });
      for (let i = 0; i < 200; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const s = await utils.admin.eventFinder.runStatus.fetch({ jobId }, { staleTime: 0 });
        if (s.status === "FAILED") {
          setLastRun({ jobId });
          toast.error(s.error ?? "The run failed");
          return;
        }
        if (s.status !== "SUCCEEDED") continue;
        const result = s.result as RunSummary | { skipped: string } | null;
        if (result && "pinned" in result) {
          if (result.error) toast.error(result.error);
          // Success shows as the cost toast, with this title.
          setLastRun({
            jobId,
            done: result.error
              ? undefined
              : result.pinned
                ? `${result.pinned} new event pin${result.pinned === 1 ? "" : "s"} dropped`
                : "No new events this time",
          });
        } else setLastRun({ jobId });
        return;
      }
      toast("Still running: check back in a few minutes.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the run");
    } finally {
      setRunning(false);
      refresh();
    }
  }

  return (
    <article className="bg-card border-foreground/10 rounded-[1.4rem] border-2 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <Avatar src={w.creator.profileUrl} name={w.creator.name} className="size-10" />
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-xs">{w.creator.name}</p>
          <h3 className="font-hud flex items-center gap-2 text-lg font-semibold">
            <MapPin className="size-4" aria-hidden /> {w.areaName}
            <span className="text-muted-foreground text-sm font-normal">
              · within {w.radiusKm} km
            </span>
          </h3>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {w.interests.length ? w.interests.join(", ") : "All kinds of events"} · daily at{" "}
            {hourLabel(w.runHour)} ({w.timeZone}) · up to {w.maxPinsPerRun} new pins a day
          </p>
        </div>
        <StatusPill tone={w.active ? "success" : "neutral"} dot>
          {w.active ? "Active" : "Paused"}
        </StatusPill>
      </div>

      <div className="mt-3 rounded-xl border p-3 text-sm">
        {summary ? (
          <>
            <p>
              <span className="font-semibold">Last run {when(summary.at, w.timeZone)}:</span>{" "}
              {summary.pinned} new pin{summary.pinned === 1 ? "" : "s"} · found {summary.found} ·{" "}
              {summary.duplicates} already pinned · {summary.outside} outside the area
              {summary.overLimit ? ` · ${summary.overLimit} left for tomorrow` : ""}
              {summary.found > summary.placed
                ? ` · ${summary.found - summary.placed} without an exact venue`
                : ""}
            </p>
            {summary.error && <p className="text-destructive mt-1 text-xs">{summary.error}</p>}
            {summary.pins.length > 0 && (
              <ul className="text-muted-foreground mt-1 text-xs">
                {summary.pins.map((p) => (
                  <li key={`${p.title}-${p.startDate}`}>
                    + {p.title} · {dayLabel(p.startDate)}
                    {p.venue ? ` · ${p.venue}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">
            Not run yet. It runs on the worker&apos;s next look.
          </p>
        )}
        {w.active && (
          <p className="text-muted-foreground mt-1 text-xs">
            Next run {when(w.nextRunAt, w.timeZone)} · {w.pinnedTotal} events pinned so far
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {lastRun && !running && (
          <AiCostNote target={{ since: new Date(0), jobId: lastRun.jobId }} done={lastRun.done} />
        )}
        <Button size="sm" disabled={running} onClick={() => void run()}>
          {running ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {running ? "Searching…" : "Run now"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={setActive.isPending}
          onClick={() => setActive.mutate({ id: w.id, active: !w.active })}
        >
          {w.active ? <Pause /> : <Play />} {w.active ? "Pause" : "Resume"}
        </Button>
        <Button size="sm" variant="outline" onClick={onEdit}>
          <Pencil /> Edit
        </Button>
        <Button size="sm" variant="outline" onClick={() => setShowPins((s) => !s)}>
          <CalendarSearch /> Pinned events ({w.pinnedTotal})
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>
          <Trash2 /> Delete
        </Button>
      </div>

      {showPins && <PinnedEvents watchId={w.id} />}

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this event search?"
        description={`It stops searching ${w.areaName} for ${w.creator.name}. Pins it already dropped stay until their events end.`}
        busy={remove.isPending}
        onConfirm={() => remove.mutate({ id: w.id })}
      />
    </article>
  );
}

function PinnedEvents({ watchId }: { watchId: string }) {
  const found = api.admin.eventFinder.found.useQuery({ id: watchId });
  if (found.isLoading) return <Skeleton className="mt-3 h-24 rounded-xl" />;
  if (found.isError) return <p className="text-destructive mt-3 text-sm">{found.error.message}</p>;
  if (!found.data?.length)
    return <p className="text-muted-foreground mt-3 text-sm">No events pinned yet.</p>;
  return (
    <ul className="mt-3 divide-y rounded-xl border text-sm">
      {found.data.map((e) => (
        <li key={e.id} className="flex flex-wrap items-center gap-2 p-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{e.title}</p>
            <p className="text-muted-foreground truncate text-xs">
              {new Date(e.startDate).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })}
              {e.venueName || e.address ? ` · ${e.venueName ?? e.address}` : ""}
            </p>
          </div>
          <StatusPill
            tone={
              e.pinStatus === "live" ? "success" : e.pinStatus === "ended" ? "neutral" : "danger"
            }
            dot
          >
            {e.pinStatus === "live" ? "Live" : e.pinStatus === "ended" ? "Ended" : "Pin deleted"}
          </StatusPill>
          {e.url && (
            <a
              href={e.url}
              target="_blank"
              rel="noreferrer"
              className="text-muted-foreground hover:text-foreground"
              aria-label="Event page"
            >
              <ExternalLink className="size-4" />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function WatchDialog({ watch, onClose }: { watch?: Watch; onClose: () => void }) {
  const utils = api.useUtils();
  const brands = api.fan.creator.getCreators.useQuery();
  const [creatorId, setCreatorId] = useState(watch?.creatorId ?? "");
  const [center, setCenter] = useState(
    watch ? { lat: watch.latitude, lng: watch.longitude } : null,
  );
  const [areaName, setAreaName] = useState(watch?.areaName ?? "");
  const [radiusKm, setRadiusKm] = useState(String(watch?.radiusKm ?? 20));
  const [interests, setInterests] = useState(watch?.interests.join(", ") ?? "");
  const [maxPins, setMaxPins] = useState(String(watch?.maxPinsPerRun ?? 10));
  const [runHour, setRunHour] = useState(watch?.runHour ?? 6);
  const [timeZone, setTimeZone] = useState(watch?.timeZone ?? browserZone());
  const brand = useMemo(
    () => brands.data?.find((b) => b.id === creatorId),
    [brands.data, creatorId],
  );

  const save = api.admin.eventFinder.save.useMutation({
    onSuccess: () => {
      void utils.admin.eventFinder.list.invalidate();
      toast.success(
        watch
          ? "Saved. It runs again shortly."
          : "Event search added. Its first run starts shortly.",
      );
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  const radius = Number(radiusKm);
  const canSave = Boolean(creatorId && center && areaName.trim().length >= 2 && radius >= 1);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{watch ? "Edit event search" : "New event search"}</DialogTitle>
          <DialogDescription>
            Every day it looks for upcoming events in the area and drops live event pins for the
            brand at each venue: shown from when they&apos;re found until the event ends, collected
            within 75 m, unlimited collections, no auto-collect.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Brand</Label>
            <BrandPicker
              className="w-full"
              brands={brands.data}
              value={brand}
              loading={brands.isPending}
              onChange={(b) => setCreatorId(b.id)}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Area</Label>
            <p className="text-muted-foreground text-xs">
              Search for the town or click its centre; only events within the radius get a pin.
            </p>
            <MapPicker
              value={center}
              radiusMetres={radius >= 1 ? radius * 1000 : undefined}
              onChange={setCenter}
              onPlace={(p) => {
                if (!areaName.trim()) setAreaName(p.address ?? p.name);
              }}
              showInputs={false}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ef-area">Area name to search</Label>
              <Input
                id="ef-area"
                value={areaName}
                placeholder="Clinton, IA"
                maxLength={120}
                onChange={(e) => setAreaName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ef-radius">Radius (km)</Label>
              <Input
                id="ef-radius"
                type="number"
                min={1}
                max={150}
                value={radiusKm}
                onChange={(e) => setRadiusKm(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ef-interests">What to look for (optional)</Label>
            <Input
              id="ef-interests"
              value={interests}
              placeholder="live music, festivals, farmers markets — empty finds all kinds"
              onChange={(e) => setInterests(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ef-max">New pins a day, at most</Label>
              <Input
                id="ef-max"
                type="number"
                min={1}
                max={50}
                value={maxPins}
                onChange={(e) => setMaxPins(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Runs daily at</Label>
              <Select value={String(runHour)} onValueChange={(v) => setRunHour(Number(v))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 24 }, (_, h) => (
                    <SelectItem key={h} value={String(h)}>
                      {hourLabel(h)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ef-tz">Area time zone</Label>
              <Input
                id="ef-tz"
                value={timeZone}
                placeholder="America/Chicago"
                onChange={(e) => setTimeZone(e.target.value.trim())}
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!canSave || save.isPending}
            onClick={() =>
              center &&
              save.mutate({
                id: watch?.id,
                creatorId,
                areaName: areaName.trim(),
                latitude: center.lat,
                longitude: center.lng,
                radiusKm: radius,
                interests: interests
                  .split(",")
                  .map((i) => i.trim())
                  .filter(Boolean),
                maxPinsPerRun: Math.max(1, Math.min(50, Math.round(Number(maxPins) || 10))),
                runHour,
                timeZone,
                active: watch?.active ?? true,
              })
            }
          >
            {save.isPending && <Loader2 className="animate-spin" />}
            {watch ? "Save" : "Add event search"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
