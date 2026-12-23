"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, Puzzle, Trophy, type LucideIcon } from "lucide-react";
import { useQueryParams, useRouter } from "~/lib/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MapCanvas, type MapCanvasHandle } from "~/components/map/MapCanvas";
import { FilterMenu } from "~/components/map/FilterMenu";
import { LayerSheetButton } from "~/components/map/LayerSheet";
import { inLayer, useMapLayer, useMapLayers } from "~/lib/ar/layers";
import { MapSearch, MapSearchButton } from "~/components/map/MapSearch";
import { MapControls } from "~/components/map/MapControls";
import { MuralSheet } from "~/components/map/MuralSheet";
import { NearbyStrip } from "~/components/map/NearbyStrip";
import { PinSheet } from "~/components/map/PinSheet";
import { AppShell } from "~/components/shell/AppShell";
import { ProfileButton } from "~/components/shell/ProfileButton";
import { CollectCelebration } from "~/components/fx/CollectCelebration";
import { muralQueryBox } from "~/lib/murals/area";
import { HuntMapLines, type HuntOnMap } from "~/components/hunts/HuntMapLines";
import { AR_CAPTURE_RADIUS, distanceMeters } from "@wadzzo/ar-core/ar/geo";
import { LocationGate } from "~/components/shell/LocationGate";
import { FALLBACK_CENTER } from "~/lib/ar/mock";
import { pinStatus } from "@wadzzo/ar-core/ar/rarity";
import { useFeedback } from "~/lib/ar/feedback";
import { useDeviceHeading } from "~/lib/ar/useDeviceHeading";
import { useAuth, useMuralLayer, useSettings } from "~/lib/ar/store";
import type { ArPin, TravelMode } from "@wadzzo/ar-core/ar/types";
import { useGeolocation } from "~/lib/ar/useGeolocation";
import { useBountyAttention } from "~/lib/ar/useBountyAttention";
import { piecesInAr, useHuntsAround, waitingSpots } from "~/lib/ar/hunts";
import {
  filterPins,
  PIN_FILTERS,
  sortByDistance,
  useBrands,
  useCollectPin,
  useDiscoveryPinsQuery,
  type PinFilterId,
} from "~/lib/ar/usePins";
import { cn } from "@wadzzo/ui/lib/cn";
import { api } from "~/utils/api";
import { units } from "@wadzzo/platform/units";
import {
  type AutoCollectTimer,
  autoCollectTarget,
  createAutoCollectTimer,
} from "~/lib/ar/autoCollect";

const EMPTY_HUNTS: HuntOnMap[] = [];

/**
 * ── Map ────────────────────────────────────────────────────────────────────
 *
 * The home screen. A live, pitched Mapbox view that follows you while you
 * move, the nearest drops as a thumb rail, and a small control rail
 * (recenter, compass, 2D/3D).
 *
 * Two behaviours carry the "it's alive" feeling:
 *
 *  · Follow mode. The camera eases to each new GPS fix until you drag, then
 *    hands you the wheel until you press recenter. That's what makes it work
 *    on a bike.
 *
 *  · Auto-collect. With the setting on, any pin flagged `auto_collect` that
 *    you walk inside 75 m of is claimed for you — one at a time, ~1.2 s
 *    apart, so five pins in a market row arrive as a sequence you can watch
 *    rather than one indistinguishable pile.
 */
export default function MapScreen() {
  const router = useRouter();
  const { fix, center, status, reason: geoReason, retry: retryLocation } = useGeolocation();

  // Discovery surface: respects the viewer's "Following only" preference.
  const { pins, isLoading: pinsLoading, refetch: refetchPins } = useDiscoveryPinsQuery();
  // Treasure hunts (docs/hunts): only the fan's next spot of each hunt is offered; the others
  // don't buzz, aren't "in range" and are never auto-collected.
  const huntsAround = useHuntsAround(fix);
  const { pieces: nextSpots } = useMemo(
    () => piecesInAr(huntsAround.data ?? []),
    [huntsAround.data],
  );
  const waiting = useMemo(() => waitingSpots(pins, nextSpots), [pins, nextSpots]);
  const brands = useBrands();
  const collectPin = useCollectPin();

  const settings = useSettings();
  const feedback = useFeedback();

  /**
   * Compass map. The hook attaches its listener only once `request()` has
   * resolved, which on iOS must happen inside a user gesture — so the request
   * is fired from the compass button in `MapControls`, not from an effect
   * here. This just reads whatever heading is live.
   *
   * `null` unless the setting is on *and* a real sensor reading has arrived:
   * `useDeviceHeading` reports `source: "manual"` until then, and feeding the
   * map its initial 0° would swing it to north-up as if that were a real
   * measurement.
   */
  const compass = useDeviceHeading();
  const headingUp = settings.compassMode && compass.source === "sensor" ? compass.heading : null;

  // Attach on load when the browser needs no permission (Android, desktop)
  // and the setting is already on from a previous session. Where a permission
  // *is* required this resolves to denied-without-prompt, and the button below
  // re-asks inside a real gesture.
  useEffect(() => {
    if (settings.compassMode && compass.permission === "pending") {
      void compass.request();
    }
  }, [settings.compassMode, compass]);

  const requireAuth = useAuth((s) => s.requireAuth);
  const { count: bountyAlerts } = useBountyAttention();
  const signedIn = useAuth((s) => Boolean(s.user));

  const mapRef = useRef<MapCanvasHandle>(null);
  const [filter, setFilter] = useState<PinFilterId>("all");
  const { layers: mapLayers, loaded: layersLoaded } = useMapLayers();
  // Which drops show (docs/layers): regular ones, plus the layers turned on in the Layers sheet.
  const layerView = useMapLayer((s) => s.view);
  // A layer whose drops have all ended isn't listed any more: forget it.
  useEffect(() => {
    if (layersLoaded) useMapLayer.getState().keepOnly(mapLayers.map((l) => l.id));
  }, [mapLayers, layersLoaded]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [following, setFollowing] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [celebrating, setCelebrating] = useState<ArPin | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  /**
   * The compass button. Asking for device-orientation permission here is the
   * whole reason this lives on the map rather than in the settings list: iOS
   * only honours `requestPermission()` from inside a user gesture, so the tap
   * that switches compass mode on has to be the tap that asks.
   *
   * Switching off returns the map to north rather than abandoning it at
   * whatever heading it happened to be facing — a map left at 237° with no
   * live compass is just crooked.
   *
   * The toast is what actually confirms the tap did something. The button
   * itself only changes by a colour shift on a small glass icon — real, but
   * easy to miss glancing at a map while walking, and "on" here silently
   * depends on whether the permission prompt was even granted (denied is
   * indistinguishable from granted-but-not-turned-yet without one).
   */
  const handleToggleCompass = useCallback(() => {
    const turningOn = !settings.compassMode;
    // Turning on: back to you first, then the compass takes over.
    // Turning on: follow you again — the follow easing re-centres (once); the compass then turns the map.
    if (turningOn) setFollowing(true);
    settings.toggle("compassMode");
    if (turningOn) {
      void compass.request();
      setToast("Compass map on — turn to look around");
    } else {
      mapRef.current?.resetBearing();
      setToast("Compass map off — facing north");
    }
  }, [settings, compass]);

  /**
   * Keep the filter rail honest about the "Following only" preference.
   *
   * With that setting on, the pin set reaching this screen is *already*
   * restricted to brands you follow (see `useDiscoveryPinsQuery`). A rail
   * still offering "All" would be claiming to widen a set it cannot widen —
   * tapping it would change the label and nothing else — so the tab is
   * dropped rather than left as a control that lies about what it does, and
   * the selection moves to "Following", which is now what "everything" means.
   *
   * Available and Collected stay: those filter by *status* rather than by
   * source, so they remain meaningful within the followed set.
   */
  const filters = useMemo(
    () => (settings.followingOnly ? PIN_FILTERS.filter((f) => f.id !== "all") : PIN_FILTERS),
    [settings.followingOnly],
  );

  useEffect(() => {
    if (settings.followingOnly && filter === "all") setFilter("following");
  }, [settings.followingOnly, filter]);

  const followedIds = useMemo(
    () => new Set(brands.filter((b) => b.followed).map((b) => b.id)),
    [brands],
  );

  const visible = useMemo(() => filterPins(pins, filter, followedIds), [pins, filter, followedIds]);

  const nearby = useMemo(() => sortByDistance(visible, fix).slice(0, 12), [visible, fix]);

  // A drop picked from search may not be in the loaded list yet (or at all,
  // under the viewer's Following-only preference) — its sheet falls back to
  // the search result.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchPin, setSearchPin] = useState<ArPin | null>(null);
  const selected = useMemo(
    () =>
      pins.find((p) => p.id === selectedId) ?? (searchPin?.id === selectedId ? searchPin : null),
    [pins, selectedId, searchPin],
  );

  // ── Proximity feedback ─────────────────────────────────────────────────
  // A buzz/blip the first time each pin crosses into capture range. Keyed by
  // id rather than a count so pins drifting in and out at the boundary — GPS
  // jitter does this constantly — can't retrigger, and so a pin that goes out
  // of range and genuinely comes back later still announces itself once the
  // set has been rebuilt by a real move.
  const announced = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!fix) return;

    const inRange = new Set(
      pins
        .filter(
          (p) =>
            pinStatus(p) === "collectible" &&
            !waiting.has(p.id) &&
            distanceMeters(fix, p) <= AR_CAPTURE_RADIUS,
        )
        .map((p) => p.id),
    );

    for (const id of inRange) {
      if (!announced.current.has(id)) feedback.cameIntoRange();
    }
    announced.current = inRange;
  }, [pins, fix, feedback, waiting]);

  // ── Auto-collect ───────────────────────────────────────────────────────
  // One drop at a time, so a dense cluster plays out as a sequence: the next
  // is aimed at once the list shows the last one taken. The wait belongs to
  // the drop, not to each GPS report (lib/ar/autoCollect).
  const autoTarget = useMemo(
    () => (settings.autoCollect && signedIn && fix ? autoCollectTarget(pins, fix) : null),
    [settings.autoCollect, signedIn, fix, pins],
  );
  const latest = useRef({ fix, collectPin, feedback });
  useEffect(() => {
    latest.current = { fix, collectPin, feedback };
  });
  const autoTimer = useRef<AutoCollectTimer | null>(null);
  useEffect(() => {
    const timer = createAutoCollectTimer((next) => {
      const { fix: here, collectPin: collect, feedback: fx } = latest.current;
      if (!here) return;
      collect.mutate(
        { locationId: next.id, lat: here.lat, lng: here.lng, units: units() },
        {
          onSuccess: () => {
            setToast(`Auto-collected ${next.title}`);
            fx.captured(next.rarity);
          },
          // Quietly skipping a failure would leave auto-collect looking
          // broken; the message says whether it was range, stock or a gate.
          onError: (err) => setToast(err.message),
        },
      );
    });
    autoTimer.current = timer;
    return () => timer.stop();
  }, []);
  useEffect(() => {
    autoTimer.current?.aim(autoTarget);
  }, [autoTarget]);

  useEffect(() => {
    if (!toast) return;
    // Long enough to actually read. 2.6s suits "Pins up to date" but not a
    // four-line explanation, so scale with length and hold a floor.
    const ms = Math.min(9_000, Math.max(2_600, toast.length * 55));
    const id = setTimeout(() => setToast(null), ms);
    return () => clearTimeout(id);
  }, [toast]);

  // ── Controls ───────────────────────────────────────────────────────────
  // One button, "put me back and tell me what's here": recenter on you and refetch the pins.
  const handleRecenter = useCallback(() => {
    setFollowing(true);
    mapRef.current?.recenter(fix ?? center ?? FALLBACK_CENTER);
    if (refetching) return;
    setRefetching(true);
    void refetchPins()
      .then(() => setToast("Pins up to date"))
      .catch(() => setToast("Couldn't reach the drop server"))
      .finally(() => setRefetching(false));
  }, [fix, center, refetching, refetchPins]);

  // ── Murals layer (docs/murals/plan.md §7) ────────────────────────────────
  // All / verified only / hidden: Profile › Settings › Murals.
  const muralLayer = useMuralLayer((s) => s.layer);
  const [selectedMuralId, setSelectedMuralId] = useState<string | null>(null);
  const [bounds, setBounds] = useState<{
    north: number;
    south: number;
    east: number;
    west: number;
  } | null>(null);
  // Rounded (~1 km) and kept in range when the zoomed-out globe runs past the date line.
  const muralArea = bounds && muralQueryBox(bounds);
  const muralsQuery = api.murals.inArea.useQuery(
    {
      ...(muralArea ?? { north: 0, south: 0, east: 0, west: 0 }),
      includeUnverified: muralLayer === "all",
    },
    {
      enabled: Boolean(muralArea) && muralLayer !== "off",
      placeholderData: keepPreviousData,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  );
  // ── Treasure hunts (docs/hunts) ──────────────────────────────────────────
  // The way, spots and start of every live hunt in view, for everyone. Not on a map of a whole
  // country, where they would be dots on dots.
  const huntArea = bounds && bounds.north - bounds.south < 0.6 ? muralArea : null;
  const huntsInView = api.hunts.inArea.useQuery(
    huntArea ?? { north: 0, south: 0, east: 0, west: 0 },
    {
      enabled: Boolean(huntArea),
      placeholderData: keepPreviousData,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  );
  const hunts = huntArea ? (huntsInView.data ?? EMPTY_HUNTS) : EMPTY_HUNTS;
  const openHunt = useCallback((id: string) => void router.push(`/hunts/${id}`), [router]);
  const selectedHunt = hunts.find((h) => h.spots.some((s) => s.pinId === selectedId)) ?? null;
  // A spot of a hunt in view is drawn as its puzzle piece (HuntMapLines), not as a pin as well.
  const huntSpotIds = useMemo(
    () => new Set(hunts.flatMap((h) => h.spots.flatMap((s) => (s.pinId ? [s.pinId] : [])))),
    [hunts],
  );
  const pinsOnMap = useMemo(
    () => (huntSpotIds.size ? visible.filter((p) => !huntSpotIds.has(p.id)) : visible),
    [visible, huntSpotIds],
  );
  const foundSpots = useMemo(
    () => new Set(pins.filter((p) => p.collected && huntSpotIds.has(p.id)).map((p) => p.id)),
    [pins, huntSpotIds],
  );

  const murals = muralLayer === "off" ? [] : (muralsQuery.data?.murals ?? []);
  const selectedMural = murals.find((m) => m.id === selectedMuralId) ?? null;
  const selectMural = useCallback(
    (id: string) => {
      setSelectedId(null);
      setSelectedMuralId(id);
      setFollowing(false);
      const m = murals.find((x) => x.id === id);
      if (m) mapRef.current?.flyToMural(m);
    },
    [murals],
  );

  // `/map?mural=<id>` (after a mural scan): open that mural once it's loaded.
  const { query: urlQuery } = useQueryParams();
  const focusMural = typeof urlQuery.mural === "string" ? urlQuery.mural : null;
  const focusedMural = useRef<string | null>(null);
  useEffect(() => {
    if (!focusMural || focusedMural.current === focusMural) return;
    if (!murals.some((m) => m.id === focusMural)) return;
    // Next tick, once the map has the mural's marker.
    const t = setTimeout(() => {
      focusedMural.current = focusMural;
      selectMural(focusMural);
    }, 0);
    return () => clearTimeout(t);
  }, [focusMural, murals, selectMural]);

  const handleSelect = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      setSelectedMuralId(null);
      if (!id) return;
      const pin = pins.find((p) => p.id === id);
      if (pin) mapRef.current?.flyToPin(pin);
    },
    [pins],
  );

  // "Capture in AR" opens the camera and aims at this pin — it does not
  // collect on the spot. Direct-collecting from the map sheet was what the
  // button did until now, which is a real gap between what it's labeled and
  // what it did: the whole pitch of this app is pointing your phone at the
  // world, and a button reading "Capture in AR" that skipped AR let anyone
  // farm drops without ever opening the camera.
  //
  // `?target=` is deliberately not the collection page's `?pin=` — that
  // param also puts the AR scene in single-pin mode and switches off the
  // range check, which is right for revisiting a card you already own but
  // wrong here: this pin isn't collected yet, and hiding every other nearby
  // drop from the scene would be an odd way to reward walking up to a
  // cluster of them. `target` only seeds which pin the reticle prefers once
  // you've turned toward it; you still have to aim it and press Capture.
  const handleCapture = useCallback(
    (pin: ArPin) => {
      if (!requireAuth("collect")) return;
      setSelectedId(null);
      void router.push(`/ar?target=${pin.id}`);
    },
    [requireAuth, router],
  );

  const handleDirections = useCallback(
    (pin: ArPin, mode: TravelMode) => {
      setSelectedId(null);
      void router.push(`/directions/${pin.id}?mode=${mode}`);
    },
    [router],
  );

  return (
    <AppShell>
      <div className="relative h-full w-full">
        <MapCanvas
          ref={mapRef}
          pins={pinsOnMap}
          fix={fix}
          center={center ?? FALLBACK_CENTER}
          selectedId={selectedId}
          onSelect={handleSelect}
          following={following}
          onUserPan={() => setFollowing(false)}
          onCompassGesture={() => {
            // Touching the map hands rotation back to you: compass mode off (map stays where you left it).
            if (!settings.compassMode) return;
            settings.toggle("compassMode");
            setToast("Compass off — you moved the map");
          }}
          headingUp={headingUp}
          murals={murals}
          muralDailyLimit={muralsQuery.data?.dailyLimit}
          selectedMuralId={selectedMuralId}
          onSelectMural={selectMural}
          onBoundsChange={setBounds}
          overlay={
            hunts.length > 0 && (
              <HuntMapLines
                hunts={hunts}
                onOpen={openHunt}
                selectedId={selectedId}
                onSelectSpot={handleSelect}
                found={foundSpots}
                waiting={waiting}
              />
            )
          }
        />

        {/* No fix, no game: the map behind is centred on nothing meaningful,
            so the gate covers it rather than letting someone browse pins that
            aren't near them. */}
        {!fix && <LocationGate status={status} reason={geoReason} onRetry={retryLocation} />}

        {/* ── Top HUD ──────────────────────────────────────────────────
            The All / Following filter leads the row (where the GPS "Live"
            pill used to be: with no fix the location gate covers the map
            anyway, so the pill only ever said "Live"), then search, and the
            avatar on the right with Events and Bounty stacked under it.
            Map layers (docs/layers) are in the Layers button on the right-hand rail. */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center gap-2 px-4"
          style={{ paddingTop: "calc(var(--ar-top-inset) + 14px)" }}
        >
          <FilterMenu
            filters={filters}
            value={filter}
            onChange={setFilter}
            className="pointer-events-auto"
          />

          <MapSearchButton
            onClick={() => setSearchOpen(true)}
            className="pointer-events-auto mr-auto"
          />

          {/* Events, Hunts, then Bounty, under the avatar: icon and name on one line. */}
          <div className="relative">
            {/* Balance and avatar in one capsule (signed in), opening the profile. */}
            <ProfileButton balance className="pointer-events-auto" />
            <div className="pointer-events-auto absolute top-[calc(100%+8px)] right-0 flex flex-col items-end gap-1.5">
              <HudShortcut
                icon={CalendarDays}
                label="Events"
                onClick={() => void router.push("/events")}
              />
              <HudShortcut icon={Puzzle} label="Hunts" onClick={() => void router.push("/hunts")} />
              <HudShortcut
                icon={Trophy}
                label="Bounty"
                dot={bountyAlerts > 0}
                onClick={() => void router.push("/bounty")}
              />
            </div>
          </div>
        </div>

        <MapControls
          onRecenter={handleRecenter}
          compassMode={settings.compassMode}
          onToggleCompass={handleToggleCompass}
          following={following}
          refetching={refetching}
          layers={<LayerSheetButton bare />}
        />

        {/* ── Nearby rail ──────────────────────────────────────────── */}
        <div className="absolute inset-x-0 bottom-[var(--ar-tabbar-space)] z-30">
          <NearbyStrip
            items={nearby}
            selectedId={selectedId}
            onSelect={handleSelect}
            loading={pinsLoading}
            waiting={waiting}
          />
        </div>

        {/* ── Toast ────────────────────────────────────────────────── */}
        <AnimatePresence>
          {toast && (
            <motion.div
              // Centring goes through motion's own `x`, not Tailwind's
              // `-translate-x-1/2`: motion animates `y` here, and it writes a
              // complete inline `transform` for any key it controls, which
              // silently drops the utility's translate — leaving the toast
              // sitting at `left: 50%` with nothing pulling it back by half
              // its own width, off-centre to the right.
              style={{ x: "-50%" }}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.96 }}
              // Short confirmations ("Pins up to date") keep the pill; a full
              // explanation has to wrap instead of running off both edges of
              // the phone, and reads badly as wide-tracked uppercase.
              className={cn(
                "ar-glass absolute top-[108px] left-1/2 z-40 max-w-[min(86%,23rem)] px-4 py-2",
                toast.length > 42 ? "rounded-2xl" : "rounded-full",
              )}
            >
              <p
                className={cn(
                  "font-hud text-ar-green-hot text-[11px] font-semibold",
                  toast.length > 42
                    ? "text-center leading-relaxed tracking-[0.03em]"
                    : "tracking-[0.12em] whitespace-nowrap uppercase",
                )}
              >
                {toast}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <MapSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        fix={fix}
        onPickPin={(pin) => {
          // A match the current filter hides would open a sheet with no marker.
          if (filterPins([pin], filter, followedIds).length === 0 && !settings.followingOnly) {
            setFilter("all");
          }
          // Same for its layer: turn on the layer it's in (or regular drops).
          if (!inLayer(pin, layerView)) useMapLayer.getState().reveal(pin.layer?.id ?? null);
          setSearchPin(pin);
          setSelectedId(pin.id);
          setFollowing(false);
          mapRef.current?.flyToPin(pin);
        }}
        onPickPlace={(coords) => {
          setSelectedId(null);
          setFollowing(false);
          mapRef.current?.recenter(coords, { zoom: 15.5 });
        }}
      />

      <MuralSheet
        mural={selectedMural}
        dailyLimit={muralsQuery.data?.dailyLimit ?? 3}
        fix={fix}
        onClose={() => setSelectedMuralId(null)}
      />

      <PinSheet
        pin={selected}
        fix={fix}
        onClose={() => setSelectedId(null)}
        onCapture={handleCapture}
        onDirections={handleDirections}
        hunt={
          selected?.hunt ??
          (selectedHunt && {
            id: selectedHunt.id,
            title: selectedHunt.title,
            position: selectedHunt.spots.find((s) => s.pinId === selectedId)?.position ?? 1,
            total: selectedHunt.spots.length,
          })
        }
        waiting={selected ? waiting.has(selected.id) : false}
      />

      <AnimatePresence>
        {celebrating && (
          <CollectCelebration
            pin={celebrating}
            onDone={() => {
              const id = celebrating.id;
              setCelebrating(null);
              void router.push(`/collection/${id}`);
            }}
          />
        )}
      </AnimatePresence>
    </AppShell>
  );
}

/** A shortcut pill under the avatar (Events, Hunts, Bounty): icon and name on one line. */
function HudShortcut({
  icon: Icon,
  label,
  onClick,
  dot = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  /** Something behind it needs you (a bounty win or reply). */
  dot?: boolean;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      onClick={onClick}
      aria-label={dot ? `${label} (needs you)` : label}
      className="ar-glass group text-ar-dim hover:text-ar-text relative flex h-8 items-center gap-1.5 rounded-full pr-3 pl-2.5 transition-colors"
    >
      <Icon size={15} strokeWidth={2.2} className="shrink-0" />
      <span className="font-hud text-ar-text text-[10px] leading-none font-semibold tracking-[0.12em] uppercase">
        {label}
      </span>
      {dot && (
        <span
          aria-hidden
          className="bg-ar-green-hot absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full shadow-[0_0_8px_hsl(var(--ar-green)/0.9)]"
        />
      )}
    </motion.button>
  );
}
