"use client";

import { Loader2, Plus, Smartphone, Trash2 } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";

import { Switch } from "@wadzzo/ui/components/switch";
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
import { Input } from "@wadzzo/ui/poster/input";
import { PageBody, PageHeader } from "@wadzzo/ui/poster/page-header";
import { StatusPill } from "@wadzzo/ui/patterns/status-pill";

import { DataTable, type Column } from "~/ui/data-table";
import { Field } from "~/ui/form-page";
import { api, type RouterOutputs } from "~/utils/api";

type Release = RouterOutputs["admin"]["appReleases"]["list"][number];
type Platform = "ios" | "android";
type Channel = "store" | "beta";

const PLATFORM_LABEL: Record<Platform, string> = { ios: "iOS", android: "Android" };
const CHANNEL_LABEL: Record<Platform, Record<Channel, string>> = {
  ios: { store: "App Store", beta: "TestFlight" },
  android: { store: "Google Play", beta: "Play testing" },
};

/** Admin › App releases (Wadzzo only): what the mobile app compares itself to. */
export default function AppReleasesPage() {
  const releases = api.admin.appReleases.list.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const [publishing, setPublishing] = useState(false);
  const [removing, setRemoving] = useState<Release | null>(null);
  const utils = api.useUtils();
  const remove = api.admin.appReleases.remove.useMutation({
    onSuccess: () => {
      toast.success("Release removed");
      void utils.admin.appReleases.invalidate();
      setRemoving(null);
    },
    onError: (e) => toast.error(e.message),
  });

  // The newest row per platform + channel is the one apps compare to.
  const live = new Set<string>();
  const seen = new Set<string>();
  for (const r of releases.data ?? []) {
    const key = `${r.platform}:${r.channel}`;
    if (!seen.has(key)) {
      seen.add(key);
      live.add(r.id);
    }
  }

  const columns: Column<Release>[] = [
    {
      id: "release",
      header: "Release",
      skeleton: "person",
      cell: (r) => (
        <div>
          <p className="font-medium tabular-nums">
            {r.version}
            {r.build != null && <span className="text-muted-foreground"> ({r.build})</span>}{" "}
            {live.has(r.id) && <StatusPill tone="success">Live</StatusPill>}
          </p>
          <p className="text-muted-foreground text-xs">
            {PLATFORM_LABEL[r.platform as Platform] ?? r.platform} ·{" "}
            {CHANNEL_LABEL[r.platform as Platform]?.[r.channel as Channel] ?? r.channel}
          </p>
        </div>
      ),
    },
    {
      id: "rule",
      header: "Older builds",
      skeleton: "pill",
      cell: (r) =>
        r.force ? (
          <StatusPill tone="danger">Must update</StatusPill>
        ) : (
          <StatusPill tone="neutral">A/B must · C offered</StatusPill>
        ),
    },
    {
      id: "notes",
      header: "What’s new",
      skeleton: "text",
      cell: (r) =>
        r.notes.length ? (
          <ul className="text-muted-foreground max-w-md list-disc pl-4 text-xs">
            {r.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        ) : (
          <span className="text-muted-foreground text-xs">—</span>
        ),
    },
    {
      id: "when",
      header: "Published",
      skeleton: "mono",
      cell: (r) => (
        <span className="text-muted-foreground text-xs">
          {new Date(r.createdAt).toLocaleString()}
        </span>
      ),
    },
  ];

  return (
    <PageBody wide>
      <PageHeader
        eyebrow="Admin"
        title="App releases"
        description="Publish a release once it's live in the store or on TestFlight. Phones behind in A or B (A.B.C) must update; behind in C or the build number they're offered it. Phones newer than the store release are testers' and follow TestFlight. Takes up to a minute to reach phones."
        actions={
          <Button onClick={() => setPublishing(true)}>
            <Plus /> Publish release
          </Button>
        }
      />

      <DataTable
        className="mt-6"
        label="App releases"
        columns={columns}
        rows={releases.data}
        rowKey={(r) => r.id}
        loading={releases.isPending}
        skeletonRows={3}
        error={releases.error?.message}
        onRetry={() => void releases.refetch()}
        actions={(r) => [{ label: "Remove", icon: Trash2, onSelect: () => setRemoving(r) }]}
        empty={{
          icon: Smartphone,
          title: "No releases yet",
          description:
            "Until one is published, iOS phones are compared with the App Store's live version.",
        }}
      />

      {publishing && <PublishDialog onClose={() => setPublishing(false)} />}

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove release?"
        description={
          removing &&
          `${removing.version} (${CHANNEL_LABEL[removing.platform as Platform]?.[removing.channel as Channel] ?? removing.channel}). The release before it counts again.`
        }
        confirmLabel="Remove"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate({ id: removing.id })}
      />
    </PageBody>
  );
}

function Segment<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="border-input inline-flex rounded-lg border p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={
            "rounded-md px-3 py-1.5 text-sm " +
            (o.value === value ? "bg-primary text-primary-foreground" : "text-muted-foreground")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PublishDialog({ onClose }: { onClose: () => void }) {
  const utils = api.useUtils();
  const [platform, setPlatform] = useState<Platform>("ios");
  const [channel, setChannel] = useState<Channel>("beta");
  const [version, setVersion] = useState("");
  const [build, setBuild] = useState("");
  const [notes, setNotes] = useState(["", "", ""]);
  const [url, setUrl] = useState("");
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string>();

  const publish = api.admin.appReleases.publish.useMutation({
    onSuccess: () => {
      toast.success("Release published");
      void utils.admin.appReleases.invalidate();
      onClose();
    },
    onError: (e) => setError(e.message),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    publish.mutate({
      platform,
      channel,
      version: version.trim(),
      build: build.trim() ? Number(build) : null,
      notes: notes.map((n) => n.trim()).filter(Boolean),
      url: url.trim() ? url.trim() : null,
      force,
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !publish.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle className="font-hud">Publish release</DialogTitle>
            <DialogDescription>
              Only once the build is live there: phones are sent to it as soon as this is saved.
            </DialogDescription>
          </DialogHeader>
          <div className="my-5 grid gap-4">
            <div className="flex flex-wrap gap-3">
              <Segment
                value={platform}
                onChange={setPlatform}
                options={[
                  { value: "ios", label: "iOS" },
                  { value: "android", label: "Android" },
                ]}
              />
              <Segment
                value={channel}
                onChange={setChannel}
                options={[
                  { value: "beta", label: CHANNEL_LABEL[platform].beta },
                  { value: "store", label: CHANNEL_LABEL[platform].store },
                ]}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Version" htmlFor="rel-version" required>
                <Input
                  id="rel-version"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="6.2.0"
                  className="font-mono"
                />
              </Field>
              <Field
                label="Build number"
                htmlFor="rel-build"
                hint={channel === "beta" ? "Testers on an older build are offered it" : undefined}
              >
                <Input
                  id="rel-build"
                  inputMode="numeric"
                  value={build}
                  onChange={(e) => setBuild(e.target.value.replace(/\D/g, ""))}
                  placeholder="15"
                  className="font-mono"
                />
              </Field>
            </div>
            <Field label="What’s new (up to 3 lines)" htmlFor="rel-note-0">
              <div className="grid gap-2">
                {notes.map((n, i) => (
                  <Input
                    key={i}
                    id={`rel-note-${i}`}
                    value={n}
                    maxLength={160}
                    onChange={(e) => setNotes(notes.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder={i === 0 ? "Trails: follow a brand’s route on the map" : ""}
                  />
                ))}
              </div>
            </Field>
            <Field
              label="Update link"
              htmlFor="rel-url"
              hint={
                channel === "beta" && platform === "ios"
                  ? "Empty opens the TestFlight app"
                  : "Empty opens the store page"
              }
            >
              <Input
                id="rel-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://"
              />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={force} onCheckedChange={setForce} /> Every older build must update
              (not only A or B)
            </label>
            {error && <p className="text-destructive text-sm">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={publish.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={publish.isPending}>
              {publish.isPending && <Loader2 className="animate-spin" />}
              Publish
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
