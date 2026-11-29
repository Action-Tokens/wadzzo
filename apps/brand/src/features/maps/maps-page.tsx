"use client";

import { formatDistanceToNowStrict } from "date-fns";
import {
  Copy,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Map as MapIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Radio,
  Search,
  Trash2,
  Type,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import toast from "react-hot-toast";

import { templateById } from "@wadzzo/map-style";
import { Checkbox } from "@wadzzo/ui/components/checkbox";
import { cn } from "@wadzzo/ui/lib/cn";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { Button, buttonVariants } from "@wadzzo/ui/poster/button";
import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@wadzzo/ui/poster/dropdown-menu";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";
import { PageBody, PageHeader } from "@wadzzo/ui/poster/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@wadzzo/ui/poster/tabs";

import { api, type RouterOutputs } from "~/utils/api";

import { NewMapDialog } from "./new-map-dialog";
import { RenameMapDialog } from "./rename-map-dialog";

export type MapSummary = RouterOutputs["maps"]["custom"]["list"][number];
type Owner = "me" | "platform";

type StatusFilter = "all" | "live" | "published" | "changes" | "draft" | "listed";
type Sort = "edited" | "name" | "created";
type View = "grid" | "list";

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All maps" },
  { id: "live", label: "Live" },
  { id: "published", label: "Published" },
  { id: "changes", label: "Unpublished changes" },
  { id: "draft", label: "Drafts" },
  { id: "listed", label: "Listed in the fan app" },
];

const SORTS: { id: Sort; label: string }[] = [
  { id: "edited", label: "Last edited" },
  { id: "name", label: "Name (A–Z)" },
  { id: "created", label: "Newest first" },
];

/** Studio's status dot: live, published, published with changes waiting, or a draft. */
function status(m: MapSummary) {
  if (m.isLive) return { tone: "bg-emerald-500", label: "Live" };
  if (m.published && m.hasUnpublishedChanges)
    return { tone: "bg-amber-500", label: `v${m.publishedVersion} · unpublished changes` };
  if (m.published) return { tone: "bg-sky-500", label: `Published v${m.publishedVersion}` };
  return { tone: "bg-zinc-400", label: "Draft" };
}

function StatusDot({ map }: { map: MapSummary }) {
  const s = status(map);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs">
      <span className={cn("size-2 shrink-0 rounded-full", s.tone)} aria-hidden />
      <span className="truncate">{s.label}</span>
    </span>
  );
}

const VIEW_KEY = "wadzzo-maps-view";
const viewListeners = new Set<() => void>();

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid"; // Storage blocked: the grid it is.
  }
}

/** Grid or list, remembered in this browser. */
function useStoredView(): [View, (v: View) => void] {
  const view = useSyncExternalStore(
    (cb) => {
      viewListeners.add(cb);
      return () => void viewListeners.delete(cb);
    },
    readView,
    () => "grid" as const,
  );
  const set = (v: View) => {
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Storage blocked: the view stays on the grid.
    }
    viewListeners.forEach((cb) => cb());
  };
  return [view, set];
}

/**
 * Pins › Maps (docs/map-editor §8.1), laid out like Mapbox Studio's styles list: search, filter
 * by status, sort, grid or list, select several to unpublish or delete. Each map opens in the
 * editor; its menu duplicates, renames, makes it live, lists it for fans, unpublishes or deletes.
 */
export default function MapsPage() {
  const admin = api.wallet.admin.checkAdmin.useQuery(undefined, { staleTime: 5 * 60_000 });
  const [tab, setTab] = useState<Owner>("me");
  const [creating, setCreating] = useState<Owner | null>(null);
  // "New map" from the /pins map switcher lands here with ?new=1.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("new") !== "1") return;
    setCreating("me");
    url.searchParams.delete("new");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);

  return (
    <PageBody wide>
      <PageHeader
        eyebrow="Tools"
        title="Maps"
        description="Design your own maps: colours, labels, buildings and drawings. Publish one and make it live to show it on your map, the fan app and embeds."
        back={{ href: "/pins", label: "Map" }}
        actions={
          <Button onClick={() => setCreating(tab)}>
            <Plus /> New map
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as Owner)} className="mt-6">
        <TabsList>
          <TabsTrigger value="me">My maps</TabsTrigger>
          {admin.data && <TabsTrigger value="platform">Platform maps</TabsTrigger>}
        </TabsList>
        <TabsContent value="me" className="mt-5">
          <MapCollection owner="me" onNew={() => setCreating("me")} />
        </TabsContent>
        {admin.data && (
          <TabsContent value="platform" className="mt-5">
            <MapCollection owner="platform" onNew={() => setCreating("platform")} />
          </TabsContent>
        )}
      </Tabs>
      <NewMapDialog
        owner={creating ?? "me"}
        open={creating !== null}
        onOpenChange={(o) => !o && setCreating(null)}
      />
    </PageBody>
  );
}

function MapCollection({ owner, onNew }: { owner: Owner; onNew: () => void }) {
  const maps = api.maps.custom.list.useQuery({ owner });
  const utils = api.useUtils();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<Sort>("edited");
  const [view, setView] = useStoredView();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkDelete, setBulkDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const unpublish = api.maps.custom.unpublish.useMutation();
  const remove = api.maps.custom.delete.useMutation();

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (maps.data ?? []).filter((m) => {
      if (
        q &&
        !m.name.toLowerCase().includes(q) &&
        !(m.description ?? "").toLowerCase().includes(q)
      )
        return false;
      switch (filter) {
        case "live":
          return m.isLive;
        case "published":
          return m.published;
        case "changes":
          return m.published && m.hasUnpublishedChanges;
        case "draft":
          return !m.published;
        case "listed":
          return m.listed;
        default:
          return true;
      }
    });
    const time = (d: Date | string) => new Date(d).getTime();
    return list.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "created"
          ? time(b.createdAt) - time(a.createdAt)
          : time(b.draftUpdatedAt) - time(a.draftUpdatedAt),
    );
  }, [maps.data, query, filter, sort]);

  // Selection only holds maps that are still listed.
  const pickedMaps = shown.filter((m) => picked.has(m.id));
  const toggle = (id: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allPicked = shown.length > 0 && pickedMaps.length === shown.length;

  const refresh = () =>
    Promise.all([utils.maps.custom.list.invalidate(), utils.maps.custom.available.invalidate()]);

  /** One map at a time (each call checks permissions and live state on the server). */
  const runBulk = async (
    label: string,
    maps: MapSummary[],
    run: (m: MapSummary) => Promise<unknown>,
  ) => {
    setBusy(true);
    let done = 0;
    const failed: string[] = [];
    for (const m of maps) {
      try {
        await run(m);
        done++;
      } catch {
        failed.push(m.name);
      }
    }
    setBusy(false);
    setPicked(new Set());
    await refresh();
    if (done) toast.success(`${label} ${done} map${done === 1 ? "" : "s"}`);
    if (failed.length) toast.error(`Couldn't ${label.toLowerCase()} ${failed.join(", ")}`);
  };

  if (maps.isLoading)
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-64 rounded-[1.4rem]" />
        ))}
      </div>
    );
  if (maps.error) return <p className="text-destructive text-sm">{maps.error.message}</p>;
  if (!maps.data?.length)
    return (
      <EmptyState
        icon={MapIcon}
        title="No maps yet"
        description={
          owner === "me"
            ? "Start from Wadzzo 3D or a Mapbox style, then make it yours."
            : "Platform maps are shared by every brand on this platform."
        }
        action={
          <Button onClick={onNew}>
            <Plus /> New map
          </Button>
        }
      />
    );

  const publishedPicked = pickedMaps.filter((m) => m.published);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="bg-card focus-within:border-primary flex h-9 min-w-0 flex-1 basis-56 items-center gap-2 rounded-lg border-2 px-3">
          <Search className="text-muted-foreground size-4 shrink-0" />
          <input
            aria-label="Search maps"
            placeholder="Search maps"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")}>
              <X className="text-muted-foreground size-4" />
            </button>
          )}
        </label>
        <Select value={filter} onValueChange={(v) => setFilter(v as StatusFilter)}>
          <SelectTrigger aria-label="Filter by status" className="h-9 w-48 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
          <SelectTrigger aria-label="Sort" className="h-9 w-40 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div role="radiogroup" aria-label="View" className="flex rounded-lg border-2 p-0.5">
          {(
            [
              ["grid", LayoutGrid, "Grid"],
              ["list", List, "List"],
            ] as const
          ).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              aria-label={label}
              title={label}
              onClick={() => setView(v)}
              className={cn(
                "grid size-7 place-items-center rounded-md",
                view === v ? "bg-foreground text-background" : "hover:bg-foreground/5",
              )}
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </div>

      {pickedMaps.length > 0 && (
        <div
          role="region"
          aria-label="Selected maps"
          className="bg-foreground text-background flex flex-wrap items-center gap-2 rounded-xl px-4 py-2 text-sm"
        >
          <span className="font-semibold">{pickedMaps.length} selected</span>
          <button
            type="button"
            onClick={() => setPicked(new Set())}
            className="rounded px-2 py-1 text-xs opacity-80 hover:opacity-100"
          >
            Clear
          </button>
          <span className="flex-1" />
          <button
            type="button"
            disabled={busy || !publishedPicked.length}
            onClick={() =>
              runBulk("Unpublished", publishedPicked, (m) => unpublish.mutateAsync({ id: m.id }))
            }
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold hover:bg-white/15 disabled:opacity-40"
          >
            <EyeOff className="size-3.5" /> Unpublish
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setBulkDelete(true)}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold text-red-300 hover:bg-white/15 disabled:opacity-40"
          >
            <Trash2 className="size-3.5" /> Delete
          </button>
        </div>
      )}

      {!shown.length ? (
        <p className="text-muted-foreground py-10 text-center text-sm">No map matches.</p>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((m) => (
            <MapCard key={m.id} map={m} picked={picked.has(m.id)} onPick={() => toggle(m.id)} />
          ))}
        </div>
      ) : (
        <div className="bg-card overflow-x-auto rounded-xl border-2">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-muted-foreground border-b text-left text-xs">
              <tr>
                <th className="w-10 px-3 py-2">
                  <Checkbox
                    aria-label="Select all maps"
                    checked={allPicked}
                    onCheckedChange={() =>
                      setPicked(allPicked ? new Set() : new Set(shown.map((m) => m.id)))
                    }
                  />
                </th>
                <th className="px-2 py-2 font-semibold">Name</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Template</th>
                <th className="px-2 py-2 font-semibold">Edited</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <MapRow key={m.id} map={m} picked={picked.has(m.id)} onPick={() => toggle(m.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={bulkDelete}
        onOpenChange={setBulkDelete}
        title={`Delete ${pickedMaps.length} map${pickedMaps.length === 1 ? "" : "s"}?`}
        busy={busy}
        description={
          <span className="block space-y-1">
            <span className="block">
              {pickedMaps.map((m) => m.name).join(", ")}. Their versions go too. This can&apos;t be
              undone.
            </span>
            {pickedMaps.some((m) => m.isLive) && (
              <span className="block">One is the live map: viewers go back to Default.</span>
            )}
          </span>
        }
        onConfirm={async () => {
          await runBulk("Deleted", pickedMaps, (m) => remove.mutateAsync({ id: m.id }));
          setBulkDelete(false);
        }}
      />
    </div>
  );
}

function Thumbnail({ map, className }: { map: MapSummary; className?: string }) {
  return (
    <span className={cn("bg-surface-2 block overflow-hidden", className)}>
      {map.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- our own S3 thumbnail
        <img src={map.thumbnailUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="text-muted-foreground flex h-full items-center justify-center">
          <MapIcon className="size-1/3 max-h-10 max-w-10 opacity-40" />
        </span>
      )}
    </span>
  );
}

function MapCard({
  map,
  picked,
  onPick,
}: {
  map: MapSummary;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <div
      className={cn(
        "bg-card group relative overflow-hidden rounded-[1.4rem] border-2",
        picked ? "border-primary" : "border-foreground/10",
      )}
    >
      <Link href={`/pins/editor/${map.id}`} className="relative block aspect-[8/5]">
        <Thumbnail map={map} className="h-full w-full" />
        {map.isLive && (
          <span className="bg-primary text-primary-foreground absolute top-3 right-3 rounded-full px-2.5 py-1 text-xs font-bold">
            Live
          </span>
        )}
      </Link>
      <span
        className={cn(
          "bg-card absolute top-3 left-3 grid size-7 place-items-center rounded-md shadow transition",
          picked
            ? "opacity-100"
            : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
        )}
      >
        <Checkbox aria-label={`Select ${map.name}`} checked={picked} onCheckedChange={onPick} />
      </span>
      <div className="flex items-start gap-2 p-4">
        <div className="min-w-0 flex-1">
          <Link
            href={`/pins/editor/${map.id}`}
            className="block truncate font-bold hover:underline"
          >
            {map.name}
          </Link>
          <div className="mt-1 flex items-center gap-2">
            <StatusDot map={map} />
            {map.listed && map.creatorId && (
              <span className="text-muted-foreground text-xs">· Listed</span>
            )}
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            Edited {formatDistanceToNowStrict(new Date(map.draftUpdatedAt))} ago
          </p>
        </div>
        <MapActions map={map} />
      </div>
    </div>
  );
}

function MapRow({ map, picked, onPick }: { map: MapSummary; picked: boolean; onPick: () => void }) {
  return (
    <tr
      className={cn("border-b last:border-0", picked ? "bg-primary/10" : "hover:bg-foreground/5")}
    >
      <td className="px-3 py-2">
        <Checkbox aria-label={`Select ${map.name}`} checked={picked} onCheckedChange={onPick} />
      </td>
      <td className="px-2 py-2">
        <Link href={`/pins/editor/${map.id}`} className="flex min-w-0 items-center gap-3">
          <Thumbnail map={map} className="h-9 w-14 shrink-0 rounded-md" />
          <span className="min-w-0">
            <span className="block truncate font-semibold hover:underline">{map.name}</span>
            {map.description && (
              <span className="text-muted-foreground block truncate text-xs">
                {map.description}
              </span>
            )}
          </span>
        </Link>
      </td>
      <td className="px-2 py-2">
        <StatusDot map={map} />
        {map.listed && map.creatorId && (
          <span className="text-muted-foreground text-xs">Listed</span>
        )}
      </td>
      <td className="text-muted-foreground px-2 py-2 text-xs">
        {templateById(map.template)?.name ?? "Imported style"}
      </td>
      <td className="text-muted-foreground px-2 py-2 text-xs whitespace-nowrap">
        {formatDistanceToNowStrict(new Date(map.draftUpdatedAt))} ago
      </td>
      <td className="px-2 py-2">
        <MapActions map={map} />
      </td>
    </tr>
  );
}

/** A map's menu: edit, duplicate, rename, live, list for fans, unpublish, delete. */
function MapActions({ map }: { map: MapSummary }) {
  const router = useRouter();
  const utils = api.useUtils();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const refresh = () =>
    Promise.all([utils.maps.custom.list.invalidate(), utils.maps.custom.available.invalidate()]);
  const onError = (e: { message: string }) => toast.error(e.message);
  const duplicate = api.maps.custom.create.useMutation({
    onSuccess: async (m) => {
      await refresh();
      toast.success("Copied");
      router.push(`/pins/editor/${m.id}`);
    },
    onError,
  });
  const setLive = api.maps.custom.setLive.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success(`${map.name} is live`);
    },
    onError,
  });
  const clearLive = api.maps.custom.clearLive.useMutation({ onSuccess: refresh, onError });
  const rename = api.maps.custom.rename.useMutation({ onSuccess: refresh, onError });
  const unpublish = api.maps.custom.unpublish.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Unpublished: it's a draft again");
    },
    onError,
  });
  const preview = api.maps.custom.deletePreview.useQuery({ id: map.id }, { enabled: deleting });
  const remove = api.maps.custom.delete.useMutation({
    onSuccess: async () => {
      setDeleting(false);
      await refresh();
      toast.success("Map deleted");
    },
    onError,
  });

  const owner = map.creatorId ? "me" : "platform";
  const p = preview.data;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${map.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => router.push(`/pins/editor/${map.id}`)}>
            <Pencil /> Edit
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={duplicate.isPending}
            onSelect={() =>
              duplicate.mutate({
                name: `${map.name} (copy)`.slice(0, 80),
                owner,
                fromMapId: map.id,
              })
            }
          >
            <Copy /> Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Type /> Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {map.isLive ? (
            <DropdownMenuItem onSelect={() => clearLive.mutate({ owner })}>
              <Radio /> Stop using as live map
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              disabled={!map.published}
              onSelect={() => setLive.mutate({ id: map.id })}
            >
              <Radio /> Set live
            </DropdownMenuItem>
          )}
          {map.creatorId && (
            <DropdownMenuItem onSelect={() => rename.mutate({ id: map.id, listed: !map.listed })}>
              {map.listed ? <EyeOff /> : <Eye />}{" "}
              {map.listed ? "Unlist from fan app" : "List in fan app"}
            </DropdownMenuItem>
          )}
          {map.published && (
            <DropdownMenuItem onSelect={() => unpublish.mutate({ id: map.id })}>
              <EyeOff /> Unpublish
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive" onSelect={() => setDeleting(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameMapDialog map={map} open={renaming} onOpenChange={setRenaming} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${map.name}?`}
        busy={remove.isPending}
        onConfirm={() => remove.mutate({ id: map.id })}
        description={
          <span className="block space-y-1">
            <span className="block">Its versions go too. This can&apos;t be undone.</span>
            {p?.isLive && (
              <span className="block">It&apos;s the live map: viewers go back to Default.</span>
            )}
            {p && p.affectedLayers > 0 && (
              <span className="block">
                {p.affectedLayers} layer{p.affectedLayers === 1 ? "" : "s"} will show on all maps.
              </span>
            )}
            {p && p.affectedEmbeds > 0 && (
              <span className="block">
                {p.affectedEmbeds} embed{p.affectedEmbeds === 1 ? "" : "s"} will show the live map
                instead.
              </span>
            )}
          </span>
        }
      />
    </>
  );
}

/** "Manage maps" link used by the switcher. */
export function ManageMapsLink({ className }: { className?: string }) {
  return (
    <Link
      href="/pins/editor"
      className={buttonVariants({ variant: "outline", size: "sm", className })}
    >
      Manage maps
    </Link>
  );
}
