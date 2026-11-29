"use client";

import type { EmbedGesture, EmbedPinSource, EmbedTheme, PinType } from "@wadzzo/db";
import {
  ArrowLeft,
  Crosshair,
  Laptop,
  Loader2,
  Monitor,
  PanelLeft,
  Smartphone,
} from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { EmbedInstall } from "~/components/embeds/embed-install";
import { EmbedStats } from "~/components/embeds/embed-stats";
import { Button } from "@wadzzo/ui/poster/button";
import { Input } from "@wadzzo/ui/poster/input";
import { Label } from "@wadzzo/ui/components/label";
import { Switch } from "@wadzzo/ui/components/switch";
import { Textarea } from "@wadzzo/ui/poster/textarea";
import {
  DEFAULT_DRAFT,
  type EmbedDraft,
  PIN_TYPE_LABEL,
  previewUrl,
  WADZZO_AR_URL,
} from "@wadzzo/schemas/embed";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { cn } from "@wadzzo/ui/lib/cn";
import { api } from "~/utils/api";
import { platformBranding } from "@wadzzo/platform/branding";

type Tab = "settings" | "install" | "stats";
const AR_ORIGIN = new URL(WADZZO_AR_URL).origin;
const ACCENTS = ["#39ff88", "#7d2a3c", "#1f5b33", "#1d4ed8", "#ea580c", "#7c3aed", "#0f172a"];
const WIDTHS = [
  { id: "hero", label: "Hero", icon: Monitor, width: "100%" },
  { id: "sidebar", label: "Sidebar", icon: PanelLeft, width: "420px" },
  { id: "phone", label: "Phone", icon: Smartphone, width: "375px" },
] as const;

/**
 * ── /embeds/[id] ───────────────────────────────────────────────────────────
 *
 * Edit one website map (`id` = "new" to create). The right side is the real
 * embed in preview mode: settings are pushed into it by postMessage so it
 * updates in place, and it reports where you've panned so "Set start view
 * here" can save exactly the view you see.
 */
export default function EmbedEditorPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const pathname = usePathname() ?? "";
  const id = params?.id ?? "";
  const isNew = id === "new";
  const tabParam = search?.get("tab");
  const tab: Tab = tabParam === "install" ? "install" : tabParam === "stats" ? "stats" : "settings";
  const setTab = (t: Tab) => {
    const next = new URLSearchParams(search?.toString());
    if (t === "settings") next.delete("tab");
    else next.set("tab", t);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const existing = api.embeds.get.useQuery(
    { id },
    { enabled: !!id && !isNew, refetchOnWindowFocus: false },
  );
  const me = api.fan.creator.meCreator.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const creatorId = existing.data?.creatorId ?? me.data?.id ?? null;
  const [draft, setDraft] = useState<EmbedDraft | null>(null);
  const [dirty, setDirty] = useState(false);

  // Start the draft from the defaults or the saved embed, once (during render, no extra pass).
  if (!draft) {
    if (isNew) setDraft(DEFAULT_DRAFT);
    else if (existing.data) {
      const { id: _i, creatorId: _c, createdAt: _a, updatedAt: _u, ...rest } = existing.data;
      setDraft(rest);
    }
  }

  const set = useCallback(<K extends keyof EmbedDraft>(k: K, v: EmbedDraft[K]) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setDirty(true);
  }, []);

  const utils = api.useUtils();
  const create = api.embeds.create.useMutation({
    onSuccess: (r) => {
      toast.success("Map created — copy the snippet to add it to your site");
      setDirty(false);
      void utils.embeds.list.invalidate();
      void router.replace(`/embeds/${r.id}?tab=install`);
    },
  });
  const update = api.embeds.update.useMutation({
    onSuccess: () => {
      toast.success("Saved — the live map is updated");
      setDirty(false);
      void utils.embeds.list.invalidate();
      void utils.embeds.get.invalidate({ id });
    },
  });
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  const save = () => {
    if (!draft) return;
    if (isNew) create.mutate(draft);
    else update.mutate({ id, data: draft });
  };

  if (!isNew && existing.isError) {
    return (
      <div className="p-6">
        <p className="text-destructive text-sm">{existing.error.message}</p>
        <Link href="/embeds" className="mt-2 inline-block text-sm underline">
          Back to maps
        </Link>
      </div>
    );
  }
  if (!draft) {
    return (
      <div className="flex h-[60vh] w-full items-center justify-center">
        <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col lg:h-dvh lg:overflow-hidden">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="bg-background sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b px-4 py-3 md:px-6">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/embeds" aria-label="Back to website maps">
            <ArrowLeft />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="font-hud truncate text-lg font-semibold">
            {isNew ? "New website map" : draft.name}
          </h1>
          <p className="text-muted-foreground text-xs">
            {dirty ? "Unsaved changes" : isNew ? "Not saved yet" : "All changes saved"}
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Map sections"
          className="bg-muted/40 order-last flex w-full gap-1 rounded-lg border p-1 sm:order-none sm:w-auto"
        >
          {(["settings", "install", "stats"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              disabled={isNew && t !== "settings"}
              onClick={() => setTab(t)}
              className={cn(
                "flex-1 rounded-md px-3 py-1.5 text-sm transition disabled:opacity-40 sm:flex-none",
                tab === t
                  ? "bg-primary text-primary-foreground font-medium shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t === "install" ? "Add to website" : t === "stats" ? "Stats" : "Settings"}
            </button>
          ))}
        </div>
        <Button onClick={save} disabled={saving || (!dirty && !isNew)}>
          {saving && <Loader2 className="animate-spin" />}
          {isNew ? "Create map" : "Save"}
        </Button>
      </div>
      {error && (
        <p className="bg-destructive/5 text-destructive border-b px-6 py-2 text-sm">
          {firstError(error)}
        </p>
      )}

      {tab === "install" && !isNew ? (
        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <EmbedInstall id={id} draft={draft} />
        </div>
      ) : tab === "stats" && !isNew ? (
        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <EmbedStats id={id} />
        </div>
      ) : (
        <div className="grid lg:min-h-0 lg:flex-1 lg:grid-cols-[400px_1fr]">
          <div className="border-b lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
            <Settings draft={draft} set={set} />
          </div>
          <Preview
            draft={draft}
            creatorId={creatorId}
            onStartView={(v) => {
              set("centerLat", v.lat);
              set("centerLng", v.lng);
              set("zoom", v.zoom);
            }}
          />
        </div>
      )}
    </div>
  );
}

// ── Settings column ───────────────────────────────────────────────────────

function Settings({
  draft,
  set,
}: {
  draft: EmbedDraft;
  set: <K extends keyof EmbedDraft>(k: K, v: EmbedDraft[K]) => void;
}) {
  const [domainsText, setDomainsText] = useState(draft.allowedDomains.join("\n"));
  return (
    <div className="space-y-6 p-4 md:p-6">
      <Section title="Basics">
        <div className="space-y-1.5">
          <Label htmlFor="em-name">Name</Label>
          <Input
            id="em-name"
            value={draft.name}
            maxLength={80}
            onChange={(e) => set("name", e.target.value)}
          />
          <p className="text-muted-foreground text-xs">Only you see this.</p>
        </div>
        <Toggle
          title="Map is live"
          hint="Turn off to show 'Map unavailable' on websites"
          checked={draft.enabled}
          onChange={(v) => set("enabled", v)}
        />
      </Section>

      <Section title="Where the map opens">
        <p className="text-muted-foreground text-sm">
          Pan and zoom the preview to the area you want, then press <b>Set start view here</b> above
          it.
        </p>
        <p className="bg-muted rounded-lg px-3 py-2 font-mono text-xs">
          {draft.centerLat.toFixed(4)}, {draft.centerLng.toFixed(4)} · zoom {draft.zoom.toFixed(1)}
        </p>
        <Toggle
          title="“Near me” button"
          hint="Visitors can tap it to centre on their location. The browser asks for permission only when they tap."
          checked={draft.userLocation}
          onChange={(v) => set("userLocation", v)}
        />
      </Section>

      <EmbedMapField draft={draft} set={set} />

      <Section title="Look">
        <div className="space-y-1.5">
          <Label>Theme</Label>
          <Segmented<EmbedTheme>
            value={draft.theme}
            onChange={(v) => set("theme", v)}
            options={[
              { id: "AUTO", label: "Auto" },
              { id: "LIGHT", label: "Light" },
              { id: "DARK", label: "Dark" },
            ]}
          />
          <p className="text-muted-foreground text-xs">
            Auto follows each visitor&apos;s device setting.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="em-accent">Accent colour</Label>
          <div className="flex flex-wrap items-center gap-2">
            {ACCENTS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => set("accentColor", c)}
                aria-label={`Accent ${c}`}
                className={cn(
                  "h-7 w-7 rounded-full border-2",
                  draft.accentColor.toLowerCase() === c
                    ? "border-foreground"
                    : "border-transparent",
                )}
                style={{ background: c }}
              />
            ))}
            <input
              id="em-accent"
              type="color"
              value={draft.accentColor}
              onChange={(e) => set("accentColor", e.target.value)}
              className="h-8 w-10 cursor-pointer rounded border bg-transparent"
            />
          </div>
          <p className="text-muted-foreground text-xs">
            Buttons and clusters. Use your website&apos;s brand colour.
          </p>
        </div>
      </Section>

      <Section title="Which pins">
        <div className="space-y-1.5">
          <Label>Show pins from</Label>
          <Segmented<EmbedPinSource>
            value={draft.pinSource}
            onChange={(v) => set("pinSource", v)}
            options={[
              { id: "ALL", label: "All brands" },
              { id: "CREATOR", label: "Only my brand" },
            ]}
          />
          <p className="text-muted-foreground text-xs">
            {draft.pinSource === "CREATOR"
              ? "Only your own drops appear — on the map, in the list and in search."
              : `Every brand's drops in the area appear, like the ${platformBranding.name} app.`}
          </p>
        </div>
        <Label className="block pt-1">Pin types</Label>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(PIN_TYPE_LABEL) as PinType[]).map((t) => {
            const on = draft.pinTypes.includes(t);
            return (
              <button
                key={t}
                type="button"
                onClick={() =>
                  set(
                    "pinTypes",
                    on ? draft.pinTypes.filter((x) => x !== t) : [...draft.pinTypes, t],
                  )
                }
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {PIN_TYPE_LABEL[t]}
              </button>
            );
          })}
        </div>
        <p className="text-muted-foreground text-xs">
          {draft.pinTypes.length
            ? "Only the selected types show."
            : "Nothing selected = every type shows."}
        </p>
        <Toggle
          title="Filter chips"
          hint="Let visitors narrow the map by type"
          checked={draft.showFilterChips}
          onChange={(v) => set("showFilterChips", v)}
        />
      </Section>

      <Section title="Features">
        <Toggle
          title="Search box"
          hint="Search drops and places"
          checked={draft.showSearch}
          onChange={(v) => set("showSearch", v)}
        />
        <Toggle
          title="Nearby list"
          hint="A list of drops beside the map on wide screens, a strip on phones"
          checked={draft.showNearby}
          onChange={(v) => set("showNearby", v)}
        />
        <Toggle
          title="Murals"
          hint={`Street art ${platformBranding.name} users found and admins verified — shown once visitors zoom in`}
          checked={draft.showMurals}
          onChange={(v) => set("showMurals", v)}
        />
        <div className="space-y-1.5">
          <Label>Scrolling</Label>
          <Segmented<EmbedGesture>
            value={draft.gestureMode}
            onChange={(v) => set("gestureMode", v)}
            options={[
              { id: "COOPERATIVE", label: "Page scrolls (recommended)" },
              { id: "GREEDY", label: "Map grabs scroll" },
            ]}
          />
          <p className="text-muted-foreground text-xs">
            {draft.gestureMode === "COOPERATIVE"
              ? "Visitors scroll past the map normally; they zoom with Ctrl/⌘ + scroll or two fingers. Best for a homepage hero."
              : "Every scroll and drag moves the map. Fine for a full-page map, but visitors can get stuck in it."}
          </p>
        </div>
      </Section>

      <Section title="Buttons on the map">
        <LinkField
          title="Events button"
          label={draft.eventsLabel}
          url={draft.eventsUrl}
          defaultUrl={`${WADZZO_AR_URL}/events`}
          onLabel={(v) => set("eventsLabel", v)}
          onUrl={(v) => set("eventsUrl", v)}
        />
        <LinkField
          title="Bounties button"
          label={draft.bountiesLabel}
          url={draft.bountiesUrl}
          defaultUrl={`${WADZZO_AR_URL}/bounty`}
          onLabel={(v) => set("bountiesLabel", v)}
          onUrl={(v) => set("bountiesUrl", v)}
        />
      </Section>

      <Section title="Websites allowed to show this map">
        <Textarea
          rows={3}
          value={domainsText}
          placeholder={"clintoncounty-ia.gov\nvisitclinton.com"}
          onChange={(e) => {
            setDomainsText(e.target.value);
            set("allowedDomains", e.target.value.split(/[\n,\s]+/).filter(Boolean));
          }}
        />
        <p
          className={cn(
            "text-xs",
            draft.allowedDomains.length ? "text-muted-foreground" : "text-warning",
          )}
        >
          {draft.allowedDomains.length
            ? "One per line. Subdomains (www., maps.) are included. Other sites that copy your snippet get a blocked frame."
            : "Empty = any website can show this map. Add your domain to stop others copying it."}
        </p>
      </Section>
    </div>
  );
}

// ── Live preview ──────────────────────────────────────────────────────────

function Preview({
  draft,
  creatorId,
  onStartView,
}: {
  draft: EmbedDraft;
  creatorId: string | null;
  onStartView: (v: { lat: number; lng: number; zoom: number }) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState<(typeof WIDTHS)[number]["id"]>("hero");
  const [height, setHeight] = useState(520);
  const [view, setView] = useState<{
    lat: number;
    lng: number;
    zoom: number;
  } | null>(null);
  // Loaded with the settings at open; later edits go in by postMessage. The map is chosen on the
  // server (docs/map-editor §7.3), so a different map reloads the preview.
  const [src, setSrc] = useState(() => previewUrl(draft, creatorId));
  const latest = useRef({ ...draft, creatorId });
  useEffect(() => {
    latest.current = { ...draft, creatorId };
  }, [draft, creatorId]);
  const shownMap = useRef(draft.mapId);
  useEffect(() => {
    if (shownMap.current === draft.mapId) return;
    shownMap.current = draft.mapId;
    setSrc(previewUrl(latest.current, latest.current.creatorId));
  }, [draft.mapId]);

  const push = useCallback(() => {
    frame.current?.contentWindow?.postMessage(
      { type: "wadzzo-embed:config", config: latest.current },
      AR_ORIGIN,
    );
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== AR_ORIGIN) return;
      const d = e.data as {
        type?: string;
        lat?: number;
        lng?: number;
        zoom?: number;
      } | null;
      if (d?.type === "wadzzo-embed:ready") push();
      if (
        d?.type === "wadzzo-embed:view" &&
        typeof d.lat === "number" &&
        typeof d.lng === "number" &&
        typeof d.zoom === "number"
      ) {
        setView({ lat: d.lat, lng: d.lng, zoom: d.zoom });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [push]);

  useEffect(() => {
    const t = setTimeout(push, 150);
    return () => clearTimeout(t);
  }, [draft, creatorId, push]);

  const sameAsStart =
    view != null &&
    Math.abs(view.lat - draft.centerLat) < 1e-4 &&
    Math.abs(view.lng - draft.centerLng) < 1e-4 &&
    Math.abs(view.zoom - draft.zoom) < 0.05;

  return (
    <div className="bg-muted/40 flex min-h-[520px] flex-col lg:min-h-0 lg:overflow-y-auto">
      <div className="bg-background flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <div className="flex gap-1 rounded-lg border p-0.5">
          {WIDTHS.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setWidth(w.id)}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 text-xs",
                width === w.id ? "bg-muted font-medium" : "text-muted-foreground",
              )}
            >
              <w.icon className="h-3.5 w-3.5" /> {w.label}
            </button>
          ))}
        </div>
        <label className="text-muted-foreground flex items-center gap-2 text-xs">
          <Laptop className="h-3.5 w-3.5" /> Height
          <input
            type="range"
            min={360}
            max={760}
            step={20}
            value={height}
            onChange={(e) => setHeight(Number(e.target.value))}
          />
          <span className="w-12 tabular-nums">{height}px</span>
        </label>
        <Button
          size="sm"
          className="ml-auto"
          variant={sameAsStart ? "outline" : "default"}
          disabled={!view || sameAsStart}
          onClick={() => view && onStartView(view)}
        >
          <Crosshair className="mr-1.5 h-3.5 w-3.5" />
          {sameAsStart ? "This is the start view" : "Set start view here"}
        </Button>
      </div>
      <div className="flex flex-1 items-start justify-center overflow-auto p-4">
        <div
          className="bg-background overflow-hidden rounded-xl border shadow-lg transition-[width]"
          style={{
            width: WIDTHS.find((w) => w.id === width)!.width,
            maxWidth: "100%",
            height,
          }}
        >
          <iframe
            ref={frame}
            src={src}
            title="Map preview"
            className="h-full w-full border-0"
            allow="geolocation"
          />
        </div>
      </div>
      <p className="text-muted-foreground px-4 pb-3 text-center text-xs">
        Live preview — this is the real map. Stats aren&apos;t counted here.
      </p>
    </div>
  );
}

// ── Small pieces ──────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-hud text-muted-foreground text-xs font-semibold tracking-wider uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Toggle({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3">
      <span className="flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="text-muted-foreground block text-xs">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <div className="bg-muted/40 flex gap-1 rounded-xl border p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={cn(
            "flex-1 rounded-lg px-2 py-1.5 text-xs",
            value === o.id ? "bg-background font-medium shadow-sm" : "text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function LinkField({
  title,
  label,
  url,
  defaultUrl,
  onLabel,
  onUrl,
}: {
  title: string;
  label: string;
  url: string | null;
  defaultUrl: string;
  onLabel: (v: string) => void;
  onUrl: (v: string | null) => void;
}) {
  const on = url != null;
  return (
    <div className="space-y-2 rounded-xl border p-3">
      <label className="flex cursor-pointer items-center gap-3">
        <span className="flex-1 text-sm font-medium">{title}</span>
        <Switch checked={on} onCheckedChange={(v) => onUrl(v ? defaultUrl : null)} />
      </label>
      {on && (
        <div className="grid gap-2">
          <Input
            value={label}
            maxLength={40}
            onChange={(e) => onLabel(e.target.value)}
            placeholder="Button text"
          />
          <Input
            value={url ?? ""}
            type="url"
            onChange={(e) => onUrl(e.target.value)}
            placeholder="https://"
          />
          <p className="text-muted-foreground text-[11px]">
            Opens in a new tab. Use your own page, or keep {platformBranding.name}&apos;s.
          </p>
        </div>
      )}
    </div>
  );
}

function firstError(error: {
  message: string;
  data?: {
    zodError?: {
      fieldErrors?: Record<string, string[] | undefined>;
      formErrors?: string[];
    } | null;
  } | null;
}) {
  const z = error.data?.zodError;
  const field = z?.fieldErrors && Object.values(z.fieldErrors).find((v) => v?.length)?.[0];
  return field ?? z?.formErrors?.[0] ?? error.message;
}

/** Which custom map the embed shows (docs/map-editor §7.3). Hidden until the brand has maps. */
function EmbedMapField({
  draft,
  set,
}: {
  draft: EmbedDraft;
  set: <K extends keyof EmbedDraft>(k: K, v: EmbedDraft[K]) => void;
}) {
  const maps = api.maps.custom.available.useQuery(undefined, { staleTime: 60_000 });
  const published = [...(maps.data?.mine ?? []), ...(maps.data?.platform ?? [])].filter(
    (m) => m.published,
  );
  if (!published.length && !draft.mapId) return null;
  const LIVE = "__live";
  return (
    <Section title="Map">
      <div className="space-y-1.5">
        <Label htmlFor="em-map">Map style</Label>
        <Select
          value={draft.mapId ?? LIVE}
          onValueChange={(v) => set("mapId", v === LIVE ? null : v)}
        >
          <SelectTrigger id="em-map" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={LIVE}>Your live map</SelectItem>
            {published.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
                {m.creatorId ? "" : " (platform)"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs">
          &ldquo;Your live map&rdquo; follows whichever map you set live (or the default map when
          none is).{" "}
          <Link href="/pins/editor" className="underline">
            Manage maps
          </Link>
        </p>
      </div>
    </Section>
  );
}
