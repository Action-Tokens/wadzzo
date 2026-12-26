import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { CalendarDays, MapPinOff, Puzzle, Trophy, type LucideIcon } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HuntMapLines } from "~/components/hunts/HuntMapLines";
import { MapCanvas, type MapCanvasHandle } from "~/components/map/MapCanvas";
import { FilterMenu } from "~/components/map/FilterMenu";
import { LayerSheetButton } from "~/components/map/LayerSheet";
import { MapControls } from "~/components/map/MapControls";
import { MapSearch, MapSearchButton } from "~/components/map/MapSearch";
import { MapToast } from "~/components/map/MapHud";
import { NearbyStrip } from "~/components/map/NearbyStrip";
import { MuralSheet } from "~/components/map/MuralSheet";
import { PinSheet } from "~/components/map/PinSheet";
import { metersPerPixel } from "~/components/map/UserPuck";
import { LocationGate } from "~/components/shell/LocationGate";
import { ProfileButton } from "~/components/shell/ProfileButton";
import { useTabBarHeight } from "~/components/shell/BottomTabBar";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { useBountyAttention, useBrandsQuery, useCollectPin, usePinsQuery } from "~/lib/api/queries";
import { useFeedback, useSettings } from "~/lib/ar/feedback";
import { AR_CAPTURE_RADIUS, distanceMeters } from "~/lib/ar/geo";
import { warmArTextures } from "~/lib/ar/arTexture";
import { autoCollectTarget, createAutoCollectTimer, type AutoCollectTimer } from "~/lib/ar/autoCollect";
import { FALLBACK_CENTER, useGeolocation, useHeading } from "~/lib/ar/location";
import { useShownMap } from "~/lib/ar/layerDesigns";
import { inLayer, useMapLayer, useMapLayers } from "~/lib/ar/layers";
import { filterPins, NEAR_RADIUS_KM, PIN_FILTERS, pinArea, sortByDistance, useDiscoveryPins, type PinFilterId } from "~/lib/ar/pins";
import { pinStatus } from "~/lib/ar/rarity";
import type { ArPin, Coords, TravelMode } from "~/lib/ar/types";
import { useSession } from "~/lib/auth/session";
import { useHuntsAround } from "~/lib/hunts/api";
import { piecesInAr, waitingSpots } from "~/lib/hunts/rules";
import type { FanHunt } from "~/lib/hunts/types";
import { useMuralsInArea } from "~/lib/murals/api";
import { useMuralLayer } from "~/lib/murals/layer";
import { useColors, useMapMode } from "~/theme/theme";

/**
 * ── /map ───────────────────────────────────────────────────────────────────
 *
 * Port of wadzzoAR's map screen: full-bleed map, the filter + search on the
 * left and the balance + avatar capsule on the right across the top (Events
 * and Bounty under it), the control rail on the right, the nearby rail at
 * the bottom, and the pin sheet. Auto-collect claims in-range pins while the
 * app is open (foreground only, decided); a blip + haptic marks each pin
 * coming into range.
 */
/** `value` while `live`; otherwise the last value seen while it was. */
function useHeldWhileBlurred<T>(value: T, live: boolean): T {
  const [held, setHeld] = useState(value);
  if (live && held !== value) setHeld(value);
  return live ? value : held;
}

const EMPTY_HUNTS: FanHunt[] = [];
/** Hunts are drawn from this zoom in: their way and pieces mean nothing on a map of a country. */
const HUNT_MIN_ZOOM = 11;

/** How long the map must stay still before a new area of pins is loaded. */
const VIEWPORT_SETTLE_MS = 400;

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const { c } = useColors();
  const tabBarHeight = useTabBarHeight();
  // While another tab is showing, hold the last fix: this screen stays
  // mounted, and re-rendering every pin on each GPS tick nobody sees is
  // what used to make the tabs lag (they aren't frozen any more).
  const isFocused = useIsFocused();
  const geo = useGeolocation();
  const fix = useHeldWhileBlurred(geo.fix, isFocused);
  const { status, reason, precise, retry } = geo;

  // ── Which pins to load ──
  // Nearby first: until the camera has settled, load the small circle
  // around you (fast, and what you'll look at first). After that, load
  // around wherever the map is looking, wide enough to cover the screen at
  // that zoom — pan to another country and its pins load; zoom out far
  // enough and it switches to every pin in the world (clustered).
  const { width: winW, height: winH } = useWindowDimensions();
  const [viewport, setViewport] = useState<{ center: Coords; zoom: number; bearing: number } | null>(null);
  // Settle first: zooming out pinch after pinch reports "idle" after each
  // one. Waiting VIEWPORT_SETTLE_MS for the camera to stay put turns a burst
  // of zooms into one request (and any request already running for an
  // older area is cancelled — see usePinsQuery).
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onViewportIdle = useCallback((center: Coords, zoom: number, bearing: number) => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => setViewport({ center, zoom, bearing }), VIEWPORT_SETTLE_MS);
  }, []);
  useEffect(() => () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);
  const areaCenter = viewport?.center ?? fix;
  const areaKm = viewport ? ((Math.hypot(winW, winH) / 2) * metersPerPixel(viewport.center.lat, viewport.zoom) * 1.2) / 1000 : NEAR_RADIUS_KM;
  const area = pinArea(areaCenter, Math.max(NEAR_RADIUS_KM, areaKm));
  const { pins, isLoading, isFetching, refetch } = useDiscoveryPins(area);
  // Get AR's small coin/card images resized + cached server-side now, so
  // opening AR doesn't wait on (or stall decoding) full-size originals.
  useEffect(() => {
    if (!fix || pins.length === 0) return;
    const capturable = pins.filter((p) => !p.locked && !p.collected);
    const nearest = [...capturable].sort((a, b) => distanceMeters(fix, a) - distanceMeters(fix, b)).slice(0, 25);
    warmArTextures(nearest);
  }, [pins, fix]);
  const { brands } = useBrandsQuery();
  const collectPin = useCollectPin();
  const settings = useSettings();
  const feedback = useFeedback();
  // Only once location is allowed — iOS rejects the heading watch before
  // that — and only while this tab is showing (the sensor stops otherwise).
  // The screen itself follows the compass only in compass mode (the map turns with you); otherwise
  // just the location arrow reads it (MapCanvas), so turning around doesn't redraw every pin.
  const headingOn = status === "tracking" && isFocused;
  const { heading } = useHeading(headingOn && settings.compassMode);
  const headingUp = settings.compassMode ? heading : null;
  const requireAuth = useSession((s) => s.requireAuth);
  const signedIn = useSession((s) => Boolean(s.user));
  const { count: bountyAlerts } = useBountyAttention();

  const mapRef = useRef<MapCanvasHandle>(null);
  const { toggle: toggleMapMode } = useMapMode();
  // A look without a 3D view is always flat (docs/layers, layer designs).
  const { mode: mapMode, is3d, supports3d } = useShownMap();
  const { focus, mural: focusMural } = useLocalSearchParams<{ focus?: string; mural?: string }>();
  const [filter, setFilter] = useState<PinFilterId>("all");
  const { layers: mapLayers, loaded: layersLoaded } = useMapLayers();

  // Which drops show (docs/layers): regular ones, plus the layers turned on in the Layers sheet.
  const layerView = useMapLayer((s) => s.view);
  // A layer with no live drops here any more isn't listed: forget it.
  useEffect(() => {
    if (layersLoaded) useMapLayer.getState().keepOnly(mapLayers.map((l) => l.id));
  }, [mapLayers, layersLoaded]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [following, setFollowing] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [hudHeight, setHudHeight] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);

  const filters = useMemo(() => (settings.followingOnly ? PIN_FILTERS.filter((f) => f.id !== "all") : PIN_FILTERS), [settings.followingOnly]);
  useEffect(() => {
    if (settings.followingOnly && filter === "all") setFilter("following");
  }, [settings.followingOnly, filter]);

  const followedIds = useMemo(() => new Set(brands.filter((b) => b.followed).map((b) => b.id)), [brands]);
  const visible = useMemo(() => filterPins(pins, filter, followedIds), [pins, filter, followedIds]);

  // ── Treasure hunts (docs/hunts) ──────────────────────────────────────────
  // Every live hunt around, drawn as its way, pieces and start flag (HuntMapLines). A hunt spot
  // is never a coin. Only the fan's next spot of each hunt is offered; the others don't buzz, read
  // locked and are never auto-collected (before the hunts have loaded, none is offered).
  const huntsAround = useHuntsAround(fix);
  const hunts = huntsAround.data ?? EMPTY_HUNTS;
  const { pieces } = useMemo(() => piecesInAr(hunts), [hunts]);
  const waiting = useMemo(() => waitingSpots(pins, pieces), [pins, pieces]);
  const shownHunts = (viewport?.zoom ?? 16.4) >= HUNT_MIN_ZOOM ? hunts : EMPTY_HUNTS;
  const coins = useMemo(() => visible.filter((p) => !p.hunt), [visible]);
  const foundSpots = useMemo(() => new Set(pins.filter((p) => p.hunt && p.collected).map((p) => p.id)), [pins]);
  const openHunt = useCallback((id: string) => router.push(`/hunts/${id}`), []);
  // Nothing in the loaded area: Nearby lists the closest drops anywhere, as on the web (which
  // loads every live drop). Only then is the whole-world list fetched; the map keeps its area.
  // Every drop in the area, before the eyes and the filter (hiding everything isn't "empty").
  const { pins: areaPins } = usePinsQuery(area);
  const areaEmpty = area != null && area !== "world" && !isLoading && areaPins.length === 0;
  const { pins: farPins, isLoading: farLoading } = useDiscoveryPins(areaEmpty ? "world" : null);
  const farVisible = useMemo(() => filterPins(farPins, filter, followedIds), [farPins, filter, followedIds]);
  const nearby = useMemo(
    () => sortByDistance(areaEmpty ? farVisible : visible, fix).slice(0, 12),
    [areaEmpty, farVisible, visible, fix],
  );
  const nearbyLoading = isLoading || (areaEmpty && farLoading);
  // The Regular drops row counts every drop not in a layer (shown or not): in the loaded area,
  // or everywhere when that's empty (the list Nearby loads then). Same cache as the map.
  const { pins: worldPins } = usePinsQuery(areaEmpty ? "world" : null);
  const regularCount = useMemo(
    () => (areaEmpty ? worldPins : areaPins).filter((p) => !p.layer).length,
    [areaEmpty, worldPins, areaPins],
  );
  // A drop picked from search may be outside the loaded area until the map
  // settles there and fetches it — show its sheet from the search result
  // meanwhile, then from the live list once it arrives.
  const [searchPin, setSearchPin] = useState<ArPin | null>(null);

  // ── Murals layer (wadzzoAR docs/murals/plan.md §7) ───────────────────────
  // All / verified only / hidden: Profile › Settings › Murals on map.
  const muralLayer = useMuralLayer((s) => s.layer);
  const [selectedMuralId, setSelectedMuralId] = useState<string | null>(null);
  const [muralBounds, setMuralBounds] = useState<{ n: number; s: number; e: number; w: number } | null>(null);
  // ~1 km grid so small pans reuse the cached area.
  const muralArea = useMemo(
    () =>
      muralBounds && {
        n: Math.ceil(muralBounds.n * 100) / 100,
        s: Math.floor(muralBounds.s * 100) / 100,
        e: Math.ceil(muralBounds.e * 100) / 100,
        w: Math.floor(muralBounds.w * 100) / 100,
      },
    [muralBounds],
  );
  const muralsQuery = useMuralsInArea(muralArea, muralLayer === "all", muralLayer !== "off");
  const murals = useMemo(() => (muralLayer === "off" ? [] : (muralsQuery.data?.murals ?? [])), [muralLayer, muralsQuery.data]);
  const selectedMural = murals.find((m) => m.id === selectedMuralId) ?? null;
  const selected = useMemo(
    () => pins.find((p) => p.id === selectedId) ?? (searchPin?.id === selectedId ? searchPin : null),
    [pins, selectedId, searchPin],
  );

  // Blip + haptic the first time each collectible pin comes into range.
  const announced = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!fix) return;
    const inRange = new Set(pins.filter((p) => !waiting.has(p.id) && pinStatus(p) === "collectible" && distanceMeters(fix, p) <= AR_CAPTURE_RADIUS).map((p) => p.id));
    for (const id of inRange) if (!announced.current.has(id)) feedback.cameIntoRange();
    announced.current = inRange;
  }, [pins, fix, feedback, waiting]);

  // Auto-collect (foreground): one drop at a time, after a short settle. The wait belongs to the
  // drop, not to each GPS report or render, so a slow claim isn't sent twice and a failed one
  // isn't repeated while you stand there (lib/ar/autoCollect).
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
        { id: next.id, lat: here.lat, lng: here.lng },
        {
          onSuccess: () => {
            setToast(`Auto-collected ${next.title}`);
            fx.captured(next.rarity);
          },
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

  // `/map?focus=<id>` (from a card's "On the map"): open that pin once loaded.
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || focused.current === focus) return;
    const pin = pins.find((p) => p.id === focus);
    if (!pin) return;
    focused.current = focus;
    setFollowing(false);
    setSelectedId(pin.id);
    mapRef.current?.flyToPin(pin);
  }, [focus, pins]);

  // One button, "put me back and tell me what's here": recenter on you and refetch the pins.
  const handleRecenter = useCallback(() => {
    setFollowing(true);
    mapRef.current?.recenter(fix ?? FALLBACK_CENTER);
    if (refetching) return;
    setRefetching(true);
    void refetch()
      .then((r) => setToast(r.isError ? "Couldn't reach the drop server" : "Pins up to date"))
      .finally(() => setRefetching(false));
  }, [fix, refetch, refetching]);

  // Stable across pin refetches (reads the latest list from a ref): every
  // memoized marker takes this as a prop, so a new function each refetch
  // re-rendered all of them.
  const pinsRef = useRef(pins);
  useEffect(() => {
    pinsRef.current = pins;
  }, [pins]);
  const handleSelect = useCallback((id: string | null) => {
    setSelectedId(id);
    setSelectedMuralId(null);
    if (!id) return;
    const pin = pinsRef.current.find((p) => p.id === id);
    if (pin) {
      setFollowing(false);
      mapRef.current?.flyToPin(pin);
    }
  }, []);

  // A far drop isn't in the loaded area yet: open it like a search result (sheet + fly there).
  const selectNearby = useCallback(
    (id: string | null) => {
      const far = id && areaEmpty ? farPins.find((p) => p.id === id) : undefined;
      if (!far) return handleSelect(id);
      setSearchPin(far);
      setSelectedId(far.id);
      setSelectedMuralId(null);
      setFollowing(false);
      mapRef.current?.flyToPin(far);
    },
    [areaEmpty, farPins, handleSelect],
  );

  // Same feel as a pin: select, stop following, ease the camera onto it.
  const muralsRef = useRef(murals);
  useEffect(() => {
    muralsRef.current = murals;
  }, [murals]);
  const handleSelectMural = useCallback((id: string) => {
    setSelectedId(null);
    setSelectedMuralId(id);
    setFollowing(false);
    const m = muralsRef.current.find((x) => x.id === id);
    if (m) mapRef.current?.flyToMural(m);
  }, []);

  // `/map?mural=<id>` (after a mural scan): open that mural once it's loaded.
  const focusedMural = useRef<string | null>(null);
  useEffect(() => {
    if (!focusMural || focusedMural.current === focusMural) return;
    if (!murals.some((m) => m.id === focusMural)) return;
    // Next tick, once the map has the mural's marker.
    const t = setTimeout(() => {
      focusedMural.current = focusMural;
      handleSelectMural(focusMural);
    }, 0);
    return () => clearTimeout(t);
  }, [focusMural, murals, handleSelectMural]);

  const handleCapture = useCallback(
    (pin: ArPin) => {
      const go = () => router.push({ pathname: "/ar", params: { target: pin.id } });
      setSelectedId(null);
      if (!requireAuth("collect", go)) return;
      go();
    },
    [requireAuth],
  );

  // Stable, so the memoized PinSheet doesn't re-render on every heading tick.
  const closeSheet = useCallback(() => setSelectedId(null), []);

  const handleDirections = useCallback((pin: ArPin, mode: TravelMode) => {
    setSelectedId(null);
    router.push({ pathname: "/directions/[id]", params: { id: pin.id, mode } });
  }, []);

  return (
    <View style={{ flex: 1 }}>
      <MapCanvas
        ref={mapRef}
        pins={coins}
        fix={fix}
        center={fix ?? FALLBACK_CENTER}
        selectedId={selectedId}
        onSelect={handleSelect}
        following={following}
        onUserPan={() => setFollowing(false)}
        onRefollow={() => setFollowing(true)}
        onCompassGesture={() => {
          // Touching the map hands rotation back to you: compass mode off (map stays where you left it).
          if (!settings.compassMode) return;
          settings.toggle("compassMode");
          setToast("Compass off — you moved the map");
        }}
        headingUp={headingUp}
        onViewportIdle={onViewportIdle}
        headingOn={headingOn}
        murals={murals}
        muralDailyLimit={muralsQuery.data?.dailyLimit}
        selectedMuralId={selectedMuralId}
        onSelectMural={handleSelectMural}
        onBoundsIdle={setMuralBounds}
        overlay={
          shownHunts.length > 0 ? (
            <HuntMapLines hunts={shownHunts} onOpen={openHunt} selectedId={selectedId} onSelectSpot={handleSelect} found={foundSpots} waiting={waiting} zoom={viewport?.zoom ?? 16.4} bearing={viewport?.bearing ?? 0} />
          ) : null
        }
      />

      {!fix && <LocationGate status={status} reason={reason} onRetry={() => void retry()} />}

      {/* Android "Approximate" location: the map works, collecting doesn't. */}
      {fix && !precise && (
        <Pressable
          onPress={() => void Linking.openSettings()}
          accessibilityRole="button"
          accessibilityLabel="Approximate location is on. Open Settings to turn on precise location."
          style={{ position: "absolute", top: insets.top + hudHeight + 10, alignSelf: "center", zIndex: 30 }}
        >
          <Glass style={{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8, borderColor: c("rarity-legendary", 0.5) }}>
            <MapPinOff size={14} strokeWidth={2.4} color={c("rarity-legendary")} />
            <Text className="text-[12px] text-ar-text">
              Approximate location — <Text className="font-bold" style={{ color: c("rarity-legendary") }}>turn on Precise</Text> to collect
            </Text>
          </Glass>
        </Pressable>
      )}

      <View
        pointerEvents="box-none"
        onLayout={(e) => setHudHeight(e.nativeEvent.layout.height)}
        style={{ position: "absolute", left: 0, right: 0, top: 0, paddingTop: insets.top + 14, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, zIndex: 30 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <FilterMenu filters={filters} value={filter} onChange={setFilter} />
          <MapSearchButton onPress={() => setSearchOpen(true)} />
        </View>
        {/* Balance and avatar in one capsule (signed in), opening the profile. */}
        <ProfileButton balance />
      </View>

      {/* Events, Hunts, then Bounty, under the avatar capsule: icon and name on one line, right-aligned. */}
      {hudHeight > 0 && (
        <View pointerEvents="box-none" style={{ position: "absolute", top: hudHeight + 8, right: 16, alignItems: "flex-end", gap: 6, zIndex: 30 }}>
          <HudShortcut icon={CalendarDays} label="Events" onPress={() => router.push("/events")} />
          <HudShortcut icon={Puzzle} label="Hunts" onPress={() => router.push("/hunts")} />
          <HudShortcut icon={Trophy} label="Bounty" dot={bountyAlerts > 0} onPress={() => router.push("/bounty")} />
        </View>
      )}

      {fix && (
        <MapControls
          mapMode={mapMode}
          onToggleMapMode={() => {
            if (!supports3d) {
              setToast("This map is 2D only");
              return;
            }
            toggleMapMode();
            setToast(is3d ? "2D map" : "3D map");
          }}
          // Below 2D / 3D: the map layers (docs/layers).
          layers={<LayerSheetButton layers={mapLayers} loaded={layersLoaded} regularCount={regularCount} />}
          onRecenter={handleRecenter}
          compassMode={settings.compassMode}
          onToggleCompass={() => {
            const turningOn = !settings.compassMode;
            // Turning on: follow you again — the native compass-follow camera
            // re-centres in one move (an extra recenter() made it jump twice).
            if (turningOn) setFollowing(true);
            settings.toggle("compassMode");
            if (!turningOn) mapRef.current?.resetBearing();
            setToast(turningOn ? "Compass map on — turn to look around" : "Compass map off — facing north");
          }}
          // Spins for ANY pin request, not only a tap: first load, a new area
          // after panning/zooming, and background refreshes.
          refetching={refetching || isFetching}
          following={following}
        />
      )}

      {fix && (
        <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: tabBarHeight + 36, zIndex: 30 }}>
          <NearbyStrip items={nearby} selectedId={selectedId} onSelect={selectNearby} loading={nearbyLoading} waiting={waiting} />
        </View>
      )}

      <MapToast text={toast} onDone={() => setToast(null)} top={insets.top + 64} />

      <MapSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        fix={fix}
        onPickPin={(pin) => {
          // A match the current filter hides would open a sheet with no marker.
          if (filterPins([pin], filter, followedIds).length === 0 && !settings.followingOnly) setFilter("all");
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

      <MuralSheet mural={selectedMural} dailyLimit={muralsQuery.data?.dailyLimit ?? 3} fix={fix} onClose={() => setSelectedMuralId(null)} />
      <PinSheet pin={selected} fix={fix} onClose={closeSheet} onCapture={handleCapture} onDirections={handleDirections} waiting={selected ? waiting.has(selected.id) : false} />
    </View>
  );
}

/** A shortcut pill under the avatar (Events, Hunts, Bounty): icon and name on one line, as on the web. */
function HudShortcut({ icon: Icon, label, onPress, dot = false }: { icon: LucideIcon; label: string; onPress: () => void; dot?: boolean }) {
  const { c } = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={dot ? `${label}, needs you` : label}>
      <Glass style={{ height: 32, borderRadius: 16, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 10, paddingRight: 12 }}>
        <Icon size={15} strokeWidth={2.2} color={c("ar-text-dim")} />
        <Text className="font-hud text-[10px] font-semibold uppercase tracking-[1.2px] text-ar-text">{label}</Text>
        {dot && <View style={{ position: "absolute", top: -2, right: -2, width: 10, height: 10, borderRadius: 5, backgroundColor: c("ar-green-hot") }} />}
      </Glass>
    </Pressable>
  );
}
