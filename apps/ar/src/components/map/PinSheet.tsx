import {
  Bike,
  Bus,
  Car,
  Navigation,
  Package,
  Puzzle,
  ScanLine,
  Timer,
  Footprints,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  AR_CAPTURE_RADIUS,
  compassPoint,
  bearingDegrees,
  distanceMeters,
  travelMinutes,
} from "@wadzzo/ar-core/ar/geo";
import { formatDistance } from "@wadzzo/platform/units";
import { pinStatus, timeRemaining } from "@wadzzo/ar-core/ar/rarity";
import type { ArPin, GeoFix, TravelMode } from "@wadzzo/ar-core/ar/types";
import { cn } from "@wadzzo/ui/lib/cn";
import { ArButton, ArLinkButton } from "~/components/ui/ArButton";
import { DETECTION_META, DetectionBadge, RarityPlate, StatusBadge } from "~/components/ui/Badges";
import { BottomSheet } from "~/components/ui/BottomSheet";
import { BrandAvatar } from "~/components/brand/BrandAvatar";
import { PinImage } from "~/components/brand/PinImage";

import { waitingStatus } from "~/lib/ar/hunts";

type HuntSpotOf = { id: string; title: string; position: number; total: number };

const MODES: { id: TravelMode; icon: typeof Bike; label: string }[] = [
  { id: "walk", icon: Footprints, label: "Walk" },
  { id: "cycle", icon: Bike, label: "Cycle" },
  { id: "transit", icon: Bus, label: "Transit" },
  { id: "drive", icon: Car, label: "Drive" },
];

/**
 * The pin detail sheet. Everything needed to decide "is this worth walking
 * to?" without leaving the map: what it is, how rare, how far, how long it'll
 * take by each mode, how many are left, and when it dies.
 *
 * The primary action changes with proximity, and that's the whole point of
 * the screen — inside 75 m it's Capture, outside it's Directions. Showing a
 * dead Capture button to someone 400 m away just teaches them the button
 * doesn't work.
 */
export function PinSheet({
  pin,
  fix,
  onClose,
  onCapture,
  onDirections,
  hunt,
  waiting = false,
}: {
  pin: ArPin | null;
  fix: GeoFix | null;
  onClose: () => void;
  onCapture: (pin: ArPin) => void;
  onDirections: (pin: ArPin, mode: TravelMode) => void;
  /** The treasure hunt this pin is a spot of: it is collected there, in order. */
  hunt?: HuntSpotOf | null;
  /** A hunt spot that isn't the fan's next one yet (docs/hunts). */
  waiting?: boolean;
}) {
  const [mode, setMode] = useState<TravelMode>("walk");

  return (
    <BottomSheet open={Boolean(pin)} onClose={onClose} labelledBy="pin-sheet-title">
      {pin && (
        <PinSheetBody
          pin={pin}
          fix={fix}
          mode={mode}
          setMode={setMode}
          onCapture={onCapture}
          onDirections={onDirections}
          hunt={hunt}
          waiting={waiting}
        />
      )}
    </BottomSheet>
  );
}

function PinSheetBody({
  pin,
  fix,
  mode,
  setMode,
  onCapture,
  onDirections,
  hunt,
  waiting,
}: {
  pin: ArPin;
  fix: GeoFix | null;
  mode: TravelMode;
  setMode: (m: TravelMode) => void;
  onCapture: (pin: ArPin) => void;
  onDirections: (pin: ArPin, mode: TravelMode) => void;
  /** The treasure hunt this pin is a spot of: it is collected there, in order. */
  hunt?: HuntSpotOf | null;
  /** A hunt spot that isn't the fan's next one yet (docs/hunts). */
  waiting: boolean;
}) {
  const rarity = pin.rarity;
  const status = waiting ? waitingStatus(pin) : pinStatus(pin);
  const ends = timeRemaining(pin.endsAt);

  const distance = fix ? distanceMeters(fix, pin) : null;
  const bearing = fix ? bearingDegrees(fix, pin) : null;
  const inRange = distance != null && distance <= AR_CAPTURE_RADIUS;
  const detection = DETECTION_META[pin.detection];

  return (
    <div className="ar-scroll max-h-[76vh] px-5 pt-2 pb-3">
      {/* ── Head ─────────────────────────────────────────────────────── */}
      <div className="flex gap-3.5">
        <div className="border-ar-line bg-ar-surface-2 relative h-[92px] w-[66px] shrink-0 overflow-hidden rounded-[11px] border">
          <PinImage
            src={pin.imageUrl}
            alt=""
            className={cn(
              "h-full w-full object-cover",
              (status === "expired" || status === "depleted") && "brightness-50 saturate-0",
            )}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <RarityPlate rarity={rarity} size="sm" />
            <StatusBadge status={status} />
          </div>

          <h2
            id="pin-sheet-title"
            className="font-hud text-ar-text text-[17px] leading-tight font-bold"
          >
            {pin.title}
          </h2>

          <Link
            href={`/brands/${pin.brandId}`}
            className="text-ar-dim hover:text-ar-text mt-1.5 inline-flex items-center gap-1.5 text-[12px] transition-colors"
          >
            <BrandAvatar
              src={pin.brandImageUrl}
              className="h-4 w-4 rounded-full ring-1 ring-white/15"
            />
            <span className="truncate">{pin.brandName}</span>
          </Link>
        </div>
      </div>

      <p className="text-ar-dim mt-3.5 text-[13px] leading-relaxed">{pin.description}</p>

      {/* ── Facts ────────────────────────────────────────────────────── */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <Fact
          icon={Navigation}
          label="Distance"
          value={distance != null ? formatDistance(distance) : "—"}
          sub={bearing != null ? compassPoint(bearing) : undefined}
          accent={inRange}
        />
        {hunt ? (
          <Fact
            icon={Puzzle}
            label="Piece"
            value={String(hunt.position)}
            sub={`of ${hunt.total}`}
          />
        ) : (
          <Fact
            icon={Package}
            label="Left"
            value={pin.remaining > 0 ? String(pin.remaining) : "0"}
            // Uncapped drops have no denominator to count against.
            sub={pin.supply != null ? `of ${pin.supply.toLocaleString()}` : "Open drop"}
          />
        )}
        <Fact
          icon={Timer}
          label="Window"
          value={ends ? ends.label.replace(" left", "") : "Open"}
          sub={ends ? undefined : "No end date"}
          danger={ends?.urgent}
        />
      </div>

      {/* ── How you claim it ─────────────────────────────────────────── */}
      <div className="rounded-ar border-ar-line mt-3 flex items-start gap-2.5 border bg-white/[0.03] p-3">
        <DetectionBadge method={pin.detection} className="mt-[1px] shrink-0" />
        <p className="text-ar-faint text-[11.5px] leading-relaxed">{detection.hint}</p>
      </div>

      {/* ── Travel ───────────────────────────────────────────────────── */}
      {distance != null && !inRange && status !== "collected" && (
        <div className="mt-4">
          <p className="font-hud text-ar-faint mb-2 text-[9.5px] font-semibold tracking-[0.22em] uppercase">
            Getting there
          </p>
          <div className="grid grid-cols-4 gap-1.5">
            {MODES.map(({ id, icon: Icon, label }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  onClick={() => setMode(id)}
                  aria-pressed={active}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-[12px] border px-1 py-2 transition-colors",
                    active
                      ? "border-ar-green/60 bg-ar-green/12 text-ar-green-hot"
                      : "border-ar-line text-ar-faint hover:text-ar-dim bg-white/[0.03]",
                  )}
                >
                  <Icon size={16} strokeWidth={2.1} />
                  <span className="font-hud text-[12px] leading-none font-bold tabular-nums">
                    {travelMinutes(distance, id)}
                    <span className="text-[8.5px] font-medium"> min</span>
                  </span>
                  <span className="font-hud text-[8px] tracking-[0.12em] uppercase">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Actions ──────────────────────────────────────────────────── */}
      <div className="mt-5 space-y-2">
        {status === "collected" ? (
          <ArLinkButton
            href={`/collection/${pin.id}`}
            variant="gold"
            size="lg"
            block
            icon={Package}
          >
            View your collectible
          </ArLinkButton>
        ) : hunt ? (
          <>
            {status === "collectible" && inRange && (
              <ArButton
                variant="primary"
                size="lg"
                block
                icon={ScanLine}
                onClick={() => onCapture(pin)}
              >
                Capture in AR
              </ArButton>
            )}
            <p className="text-ar-dim text-center text-[12.5px]">
              Spot {hunt.position} of {hunt.total} in {hunt.title}. Spots are found in order.
            </p>
            <ArLinkButton
              href={`/hunts/${hunt.id}`}
              variant="primary"
              size="lg"
              block
              icon={Puzzle}
            >
              See the treasure map
            </ArLinkButton>
          </>
        ) : status === "collectible" && inRange ? (
          <ArButton
            variant="primary"
            size="lg"
            block
            icon={ScanLine}
            onClick={() => onCapture(pin)}
          >
            Capture in AR
          </ArButton>
        ) : status === "collectible" ? (
          <>
            <ArButton
              variant="primary"
              size="lg"
              block
              icon={Navigation}
              onClick={() => onDirections(pin, mode)}
            >
              Directions &middot; {formatDistance(distance ?? 0)}
            </ArButton>
            <p className="text-ar-faint text-center text-[11px]">
              Get within {formatDistance(AR_CAPTURE_RADIUS)} to capture this one.
            </p>
          </>
        ) : (
          <>
            <ArButton variant="outline" size="lg" block disabled>
              {status === "locked" ? "Locked" : "No longer available"}
            </ArButton>
            {/* A locked pin is only worth showing if it also says what would
                unlock it — otherwise it's a dead end on the map. */}
            {status === "locked" && pin.lockReason && (
              <p className="text-ar-faint text-center text-[11px]">{pin.lockReason}</p>
            )}
          </>
        )}

        <ArLinkButton href={`/brands/${pin.brandId}`} variant="ghost" size="md" block>
          More from {pin.brandName}
        </ArLinkButton>
      </div>
    </div>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
  sub,
  accent,
  danger,
}: {
  icon: typeof Navigation;
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
  danger?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-ar border-ar-line border bg-white/[0.03] px-2.5 py-2.5",
        accent && "border-ar-green/45 bg-ar-green/[0.08]",
      )}
    >
      <div className="text-ar-faint mb-1 flex items-center gap-1.5">
        <Icon size={11} strokeWidth={2.4} />
        <span className="font-hud text-[8.5px] font-semibold tracking-[0.16em] uppercase">
          {label}
        </span>
      </div>
      <p
        className={cn(
          "font-hud text-[14px] leading-none font-bold tabular-nums",
          accent ? "text-ar-green-hot" : danger ? "text-ar-danger" : "text-ar-text",
        )}
      >
        {value}
      </p>
      {sub && <p className="text-ar-faint mt-0.5 text-[9.5px]">{sub}</p>}
    </div>
  );
}
