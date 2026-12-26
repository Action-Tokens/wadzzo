"use client";

import { hasNoExpiry } from "@wadzzo/schemas/pin-kind";
import { format, formatDistanceToNow } from "date-fns";
import {
  Check as CheckIcon,
  ChevronDown,
  ChevronUp,
  Link2,
  MapPin,
  Pencil,
  QrCode,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Marker } from "react-map-gl/mapbox";

import { BaseMap } from "~/components/map-kit/base-map";
import { PinQRDialog } from "~/components/pins/qr";
import { Button } from "@wadzzo/ui/poster/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@wadzzo/ui/components/sheet";
import { ErrorState } from "@wadzzo/ui/poster/error-state";
import { Person } from "@wadzzo/ui/patterns/person";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { StatusPill } from "@wadzzo/ui/patterns/status-pill";
import { api } from "~/utils/api";

import { Locations } from "./locations";
import { UNLIMITED_COLLECTIONS } from "@wadzzo/agent-contract";
import { TYPE_LABEL, plural, type View } from "./model";
import { platformBranding } from "@wadzzo/platform/branding";

const PRIVACY: Record<string, string> = {
  PUBLIC: "Everyone",
  PRIVATE: "Followers only",
  TIER: "Members of a tier",
  FOR_SALE: "For sale",
  NOT_FOR_SALE: "Not for sale",
  DRAFT: "Draft",
};

export type PreviewActions = {
  approve: (id: string) => void;
  reject: (id: string) => void;
  unapprove: (id: string) => void;
  remove: (id: string, title: string) => void;
};

/** Pin review's side drawer: everything about one pin, and the decision buttons. */
export function PreviewSheet({
  id,
  onClose,
  view,
  busy,
  actions,
  position,
  onStep,
}: {
  id: string | null;
  onClose: () => void;
  view: View;
  busy: boolean;
  actions: PreviewActions;
  position: { index: number; total: number } | null;
  onStep: (dir: 1 | -1) => void;
}) {
  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-xl"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {id && (
          <Body
            id={id}
            view={view}
            busy={busy}
            actions={actions}
            position={position}
            onStep={onStep}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Body({
  id,
  view,
  busy,
  actions,
  position,
  onStep,
}: {
  id: string;
  view: View;
  busy: boolean;
  actions: PreviewActions;
  position: { index: number; total: number } | null;
  onStep: (dir: 1 | -1) => void;
}) {
  const q = api.maps.pin.getReviewGroup.useQuery(id, {
    refetchOnWindowFocus: false,
  });
  const g = q.data;
  const [qrOpen, setQrOpen] = useState(false);

  return (
    <>
      {/* Header: where we are in the list + stepping, clear of the sheet's close button. */}
      <div className="flex items-center gap-1 border-b py-2 pr-12 pl-4">
        <span className="text-muted-foreground text-xs tabular-nums">
          {position ? `${position.index + 1} of ${position.total}` : "Pin"}
        </span>
        <div className="ml-auto flex gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onStep(-1)}
            disabled={!position || position.index === 0}
            aria-label="Previous pin"
            title="Previous (K)"
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onStep(1)}
            disabled={!position || position.index >= position.total - 1}
            aria-label="Next pin"
            title="Next (J)"
          >
            <ChevronDown />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isPending ? (
          <BodySkeleton />
        ) : q.isError ? (
          <div className="p-4">
            <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
          </div>
        ) : g ? (
          <>
            {g.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={g.image} alt="" className="bg-muted aspect-[16/9] w-full object-cover" />
            ) : (
              <div className="bg-muted text-muted-foreground flex aspect-[16/9] w-full items-center justify-center">
                <MapPin className="size-8" />
              </div>
            )}

            <div className="space-y-5 p-4 sm:p-5">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {g.approved === null ? (
                    <StatusPill tone="warning">In review</StatusPill>
                  ) : g.approved ? (
                    <StatusPill tone="success">Approved</StatusPill>
                  ) : (
                    <StatusPill tone="danger">Rejected</StatusPill>
                  )}
                  <StatusPill tone="neutral">{TYPE_LABEL[g.type] ?? g.type}</StatusPill>
                  {g.locationGroupTags.map((t) => (
                    <StatusPill key={t.tag.label} tone="neutral">
                      #{t.tag.label}
                    </StatusPill>
                  ))}
                </div>
                <SheetTitle className="font-hud mt-2 text-xl">{g.title}</SheetTitle>
                <SheetDescription asChild>
                  <div className="mt-2">
                    <Link
                      href={`/admin/creators/${g.creator.id}`}
                      className="inline-block rounded-md hover:opacity-80"
                    >
                      <Person
                        name={g.creator.name}
                        image={g.creator.profileUrl}
                        size="sm"
                        sub={`Submitted ${formatDistanceToNow(new Date(g.createdAt), { addSuffix: true })}`}
                      />
                    </Link>
                  </div>
                </SheetDescription>
              </div>

              {g.description && <p className="text-sm whitespace-pre-line">{g.description}</p>}

              <dl className="bg-card border-foreground/10 grid grid-cols-2 gap-x-4 gap-y-3 rounded-[1.4rem] border-2 p-4 text-sm">
                <Item label="Starts">{format(new Date(g.startDate), "MMM d, yyyy · p")}</Item>
                <Item label="Ends">
                  {hasNoExpiry(g.endDate)
                    ? "No expiry date"
                    : format(new Date(g.endDate), "MMM d, yyyy · p")}
                </Item>
                <Item label="Collection limit">
                  {g.limit < UNLIMITED_COLLECTIONS
                    ? `${g.remaining.toLocaleString()} of ${g.limit.toLocaleString()} left`
                    : "No limit"}
                </Item>
                <Item label="Who can collect">{PRIVACY[g.privacy] ?? g.privacy}</Item>
                <Item label="Locations">{plural(g.locations.length, "location")}</Item>
                <Item label="Collected">
                  {g.locations.reduce((n, l) => n + l._count.consumers, 0).toLocaleString()}
                </Item>
                {g.asset && (
                  <Item label="Reward" wide>
                    <span className="inline-flex items-center gap-2">
                      {g.asset.thumbnail && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={g.asset.thumbnail}
                          alt=""
                          className="size-5 rounded object-cover"
                        />
                      )}
                      {g.asset.name}{" "}
                      <span className="text-muted-foreground font-mono text-xs">
                        {g.asset.code}
                      </span>
                    </span>
                  </Item>
                )}
                {g.link && (
                  <Item label="Link" wide>
                    <a
                      href={g.link}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary inline-flex max-w-full items-center gap-1 truncate hover:underline"
                    >
                      <Link2 className="size-3.5 shrink-0" />{" "}
                      <span className="truncate">{g.link}</span>
                    </a>
                  </Item>
                )}
                {/* The code a brand prints for this drop, so it's visible during
                    review rather than only after approval — the question "can a
                    fan actually collect this off a sticker?" is answerable here.
                    Opens the same dialog the map uses, on the first location. */}
                {g.locations[0] && (
                  <Item label="QR code" wide>
                    <button
                      type="button"
                      onClick={() => setQrOpen(true)}
                      className="hover:bg-accent -my-1 flex w-full items-center gap-2 rounded-md py-1 text-left transition-colors"
                    >
                      <QrCode className="text-muted-foreground size-4 shrink-0" />
                      <span className="truncate">
                        Preview the code
                        {g.locations.length > 1 && (
                          <span className="text-muted-foreground">
                            {" "}
                            · {plural(g.locations.length, "code")}
                          </span>
                        )}
                      </span>
                    </button>
                  </Item>
                )}
              </dl>

              {g.locations.length > 0 && (
                <div className="h-64 overflow-hidden rounded-xl border">
                  <BaseMap
                    key={g.id}
                    initialViewState={
                      g.locations.length === 1
                        ? {
                            latitude: g.locations[0]!.latitude,
                            longitude: g.locations[0]!.longitude,
                            zoom: 15,
                          }
                        : {
                            bounds: [
                              Math.min(...g.locations.map((l) => l.longitude)),
                              Math.min(...g.locations.map((l) => l.latitude)),
                              Math.max(...g.locations.map((l) => l.longitude)),
                              Math.max(...g.locations.map((l) => l.latitude)),
                            ],
                            fitBoundsOptions: { padding: 48, maxZoom: 16 },
                          }
                    }
                  >
                    {g.locations.map((l, i) => (
                      <Marker
                        key={l.id}
                        latitude={l.latitude}
                        longitude={l.longitude}
                        anchor="center"
                      >
                        <span className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-full border-2 border-white text-[10px] font-semibold tabular-nums shadow-md">
                          {i + 1}
                        </span>
                      </Marker>
                    ))}
                  </BaseMap>
                </div>
              )}

              <div>
                <h3 className="label-caps mb-2">Locations</h3>
                <Locations groupId={g.id} title={g.title} variant="plain" />
              </div>
            </div>
          </>
        ) : null}
      </div>

      {g?.locations[0] && (
        <PinQRDialog
          open={qrOpen}
          onOpenChange={setQrOpen}
          target={{
            locationId: g.locations[0].id,
            locationGroupId: g.id,
            title: g.title,
            brandName: g.creator.name ?? platformBranding.name,
            brandImageUrl: g.creator.profileUrl,
            pinCount: g.multiPin ? g.locations.length : null,
          }}
        />
      )}

      {/* Decision bar: secondary actions left, the decision right — same order as the list rows. */}
      {g && (
        <div className="bg-card flex flex-wrap items-center gap-2 border-t px-4 py-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/pins/${g.id}/edit`}>
              <Pencil /> Edit
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            disabled={busy}
            onClick={() => actions.remove(g.id, g.title)}
          >
            <Trash2 /> Delete
          </Button>
          <div className="ml-auto flex gap-2">
            {view === "pending" ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={() => actions.reject(g.id)}
                >
                  <X /> Reject <Kbd>R</Kbd>
                </Button>
                <Button size="sm" disabled={busy} onClick={() => actions.approve(g.id)}>
                  <CheckIcon /> Approve <Kbd inverted>A</Kbd>
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => actions.unapprove(g.id)}
              >
                <RotateCcw /> Move back to review
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Item({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 min-w-0" : "min-w-0"}>
      <dt className="label-caps">{label}</dt>
      <dd className="mt-0.5 truncate">{children}</dd>
    </div>
  );
}

export function Kbd({ children, inverted }: { children: ReactNode; inverted?: boolean }) {
  return (
    <kbd
      className={
        inverted
          ? "border-primary-foreground/30 ml-0.5 hidden rounded border px-1 font-mono text-[10px] leading-4 opacity-80 sm:inline"
          : "text-muted-foreground ml-0.5 hidden rounded border px-1 font-mono text-[10px] leading-4 sm:inline"
      }
    >
      {children}
    </kbd>
  );
}

function BodySkeleton() {
  return (
    <>
      <Skeleton className="aspect-[16/9] w-full rounded-none" />
      <div className="space-y-4 p-5">
        <div className="flex gap-1.5">
          <Skeleton className="h-5 w-20 rounded-full" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-36 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </>
  );
}
