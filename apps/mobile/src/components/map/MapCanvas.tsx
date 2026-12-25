import { Camera, MapView, MarkerView, LocationPuck, Style, UserTrackingMode } from "@rnmapbox/maps";
import {
  forwardRef,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import Supercluster, { type ClusterProperties } from "supercluster";

import { AR_CAPTURE_RADIUS, distanceMeters } from "~/lib/ar/geo";
import type { ArPin, Coords, GeoFix } from "~/lib/ar/types";
import type { AreaMural } from "~/lib/murals/api";
import { useShownMap } from "~/lib/ar/layerDesigns";

import { ClusterBillboard } from "./ClusterBillboard";
import { MuralMarker } from "./MuralMarker";
import { PinMarker } from "./PinMarker";
import { metersPerPixel, UserAccuracy, UserPuck } from "./UserPuck";
import { useHeading } from "~/lib/ar/location";

export type MapCanvasHandle = {
  recenter: (coords: Coords, opts?: { zoom?: number }) => void;
  flyToPin: (pin: ArPin) => void;
  flyToMural: (mural: AreaMural) => void;
  resetBearing: () => void;
};

/**
 * ── MapCanvas ──────────────────────────────────────────────────────────────
 *
 * Port of the web's MapCanvas on `@rnmapbox/maps`, with the same camera
 * numbers: opens at zoom 16.4, pitch 48, bearing −14; recenter eases to 16.8;
 * a selected pin flies to 17.6 nudged above centre so the sheet doesn't cover
 * it; pitch ≤ 62 in 3D (the 2D map stays flat), zoom 1–19.5 (the web stops at 11; the app can see the whole world). Follows the fix until the viewer pans.
 *
 * Pins are React views (PinMarker) so they look and move exactly like the
 * web's. Zoomed out, pins that would overlap are grouped (supercluster, in
 * JS) into ClusterBillboards — a little billboard with a bento of the brands
 * inside and a count. Only what's on screen is drawn, so a world view with
 * thousands of drops is still a few dozen views.
 */
const MAX_MARKERS = 80;
const MAX_MURAL_MARKERS = 40;
/** Re-centre on the user only after they move this far (GPS jitter is ~2–5 m). */
const FOLLOW_MIN_M = 6;
/** Screen area (× the visible size) whose pins get markers when zoomed in. */
const VIEW_MARGIN = 1.5;
/** Groups stop forming above this zoom: from street level in, every pin is its own marker. */
const CLUSTER_MAX_ZOOM = 13;
/** How close (px) pins must be on screen to share a billboard. */
const CLUSTER_RADIUS = 70;
/** ~30 m grid (in degrees) for deciding which pins are "near". */
const SPLIT_GRID = 0.0003;
/** Zoom only feeds the puck's accuracy disc; don't re-render pins for less. */
const ZOOM_STEP = 0.25;

export const MapCanvas = forwardRef<
  MapCanvasHandle,
  {
    pins: ArPin[];
    fix: GeoFix | null;
    center: Coords;
    selectedId: string | null;
    onSelect: (id: string | null) => void;
    following: boolean;
    onUserPan: () => void;
    /** A gesture that turned out to be only a zoom: resume following (keeps the new zoom). */
    onRefollow?: () => void;
    /** The user touched the map while compass mode was on — the parent turns compass mode off. */
    onCompassGesture?: () => void;
    headingUp: number | null;
    /** Whether the compass may run for your location arrow (the arrow reads it itself). */
    headingOn: boolean;
    /** Where the camera settled (centre + zoom) — drives which pins get loaded. */
    onViewportIdle?: (center: Coords, zoom: number, bearing: number) => void;
    /** Murals layer (wadzzoAR docs/murals/plan.md §7). */
    murals?: AreaMural[];
    muralDailyLimit?: number;
    selectedMuralId?: string | null;
    onSelectMural?: (id: string) => void;
    onBoundsIdle?: (b: { n: number; s: number; e: number; w: number }) => void;
    /** Map layers drawn under the markers. */
    overlay?: ReactNode;
  }
>(function MapCanvas(
  {
    pins,
    fix,
    center,
    selectedId,
    onSelect,
    following,
    onUserPan,
    onRefollow,
    onCompassGesture,
    headingUp,
    headingOn,
    onViewportIdle,
    murals,
    muralDailyLimit = 3,
    selectedMuralId,
    onSelectMural,
    onBoundsIdle,
    overlay,
  },
  ref,
) {
  // The look from the layers turned on (docs/layers, layer designs), or the app's own map.
  const shown = useShownMap();
  const { is3d } = shown;
  // A design's style that fails to load (unpublished since the layers were fetched, server
  // error) falls back to the app's own map for this run, and layers / base look are fetched again.
  const queryClient = useQueryClient();
  const [badStyle, setBadStyle] = useState<string | null>(null);
  const styleLoaded = useRef<string | null>(null);
  const styleURL = shown.styleURL === badStyle ? shown.fallbackStyleURL : shown.styleURL;
  const camera = useRef<Camera>(null);
  const [zoom, setZoom] = useState(16.4);
  /** Where the camera settled last (snapped in onMapIdle); null until it has. */
  const [view, setView] = useState<Coords | null>(null);
  const lastBearing = useRef<number | null>(null);

  const recenter = useCallback((coords: Coords, opts?: { zoom?: number }) => {
    camera.current?.setCamera({
      centerCoordinate: [coords.lng, coords.lat],
      zoomLevel: opts?.zoom ?? 16.8,
      animationDuration: 900,
      animationMode: "easeTo",
    });
  }, []);
  const flyTo = useCallback((lat: number, lng: number) => {
    camera.current?.setCamera({
      centerCoordinate: [lng, lat],
      zoomLevel: 17.6,
      padding: {
        paddingBottom: 220,
        paddingTop: 0,
        paddingLeft: 0,
        paddingRight: 0,
      },
      animationDuration: 800,
      animationMode: "easeTo",
    });
  }, []);
  const flyToPin = useCallback((pin: ArPin) => flyTo(pin.lat, pin.lng), [flyTo]);
  const flyToMural = useCallback((m: AreaMural) => flyTo(m.latitude, m.longitude), [flyTo]);
  const resetBearing = useCallback(() => {
    lastBearing.current = null;
    camera.current?.setCamera({
      heading: 0,
      animationDuration: 500,
      animationMode: "easeTo",
    });
  }, []);
  useImperativeHandle(ref, () => ({ recenter, flyToPin, flyToMural, resetBearing }), [
    recenter,
    flyToPin,
    flyToMural,
    resetBearing,
  ]);

  // 2D lies the map flat; 3D tilts it back to the city view. Only the tilt is
  // touched, so the bearing (and compass mode) carry over.
  useEffect(() => {
    camera.current?.setCamera({ pitch: is3d ? 48 : 0, animationDuration: 600, animationMode: "easeTo" });
  }, [is3d]);

  // Follow the fix while the viewer hasn't taken the wheel — but only for
  // real movement: easing the camera on every GPS tick read as the whole
  // map "reloading" every second on Android.
  const followedAt = useRef<Coords | null>(null);
  useEffect(() => {
    if (!following) followedAt.current = null;
    // Compass mode follows natively (see below) — don't fight it.
    if (!following || !fix || headingUp != null) return;
    if (followedAt.current && distanceMeters(followedAt.current, fix) < FOLLOW_MIN_M) return;
    followedAt.current = { lat: fix.lat, lng: fix.lng };
    camera.current?.setCamera({
      centerCoordinate: [fix.lng, fix.lat],
      animationDuration: 850,
      animationMode: "easeTo",
    });
  }, [following, fix, headingUp]);

  // Compass mode while following you: the native camera follows with the
  // compass itself (smooth, UI-thread interpolation — like Directions).
  // Per-reading `setCamera` calls interrupted each other and lagged.
  // Re-apply native follow whenever the map tab regains focus: another
  // screen's map (Directions, AR) can leave this hidden map's follow stale,
  // and an unchanged `followUserLocation` prop would never re-send it.
  const isFocused = useIsFocused();
  /** When a gesture last dropped follow — a pinch is re-followed in onMapIdle. */
  const lostFollowAt = useRef(0);
  const [refollow, setRefollow] = useState(false);
  useEffect(() => {
    if (!isFocused) return;
    setRefollow(true);
    const t = setTimeout(() => setRefollow(false), 60);
    return () => clearTimeout(t);
  }, [isFocused]);
  const nativeCompass = headingUp != null && following && fix != null && isFocused && !refollow;

  // Compass mode after you've panned away: turn the map under a fixed "up"
  // from JS (rare; ignores < 2° jitter).
  useEffect(() => {
    if (headingUp == null || nativeCompass) return;
    const prev = lastBearing.current;
    if (prev != null && Math.abs(((headingUp - prev + 540) % 360) - 180) < 2)
      return;
    lastBearing.current = headingUp;
    camera.current?.setCamera({
      heading: headingUp,
      animationDuration: 260,
      animationMode: "easeTo",
    });
  }, [headingUp, nativeCompass]);

  // ── What to draw ──
  // Only what's on screen (plus a margin, so panning doesn't pop things in
  // at the edge). The anchor is snapped to a ~30 m grid so small drags and
  // GPS ticks don't recompute anything.
  const from = view ?? fix ?? center;
  const anchorLat = Math.round(from.lat / SPLIT_GRID) * SPLIT_GRID;
  const anchorLng = Math.round(from.lng / SPLIT_GRID) * SPLIT_GRID;
  const { width: winW, height: winH } = useWindowDimensions();
  const viewMpp = metersPerPixel(anchorLat, zoom);
  const halfLatDeg = ((winH / 2) * viewMpp * VIEW_MARGIN) / 111_320;
  const halfLngDeg =
    ((winW / 2) * viewMpp * VIEW_MARGIN) /
    (111_320 * Math.max(Math.cos((anchorLat * Math.PI) / 180), 0.01));
  const clusterZoom = Math.floor(zoom);

  // Grouping index — rebuilt only when the pin list changes. Each group
  // carries up to 4 distinct brand thumbnails for its billboard.
  const index = useMemo(() => {
    const sc = new Supercluster<
      { i: number; imgs: string[] },
      { imgs: string[] }
    >({
      radius: CLUSTER_RADIUS,
      maxZoom: CLUSTER_MAX_ZOOM,
      minPoints: 2,
      map: (p) => ({ imgs: [...p.imgs] }),
      reduce: (acc, p) => {
        for (const u of p.imgs)
          if (acc.imgs.length < 4 && !acc.imgs.includes(u)) acc.imgs.push(u);
      },
    });
    sc.load(
      pins.map((pin, i) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [pin.lng, pin.lat] },
        properties: {
          i,
          imgs: pin.brandImageUrl ? [pin.brandImageUrl] : [], // originals; the billboard thumbnails them
        },
      })),
    );
    return sc;
  }, [pins]);

  const { singles, groups } = useMemo(() => {
    const west = Math.max(anchorLng - halfLngDeg, -180);
    const east = Math.min(anchorLng + halfLngDeg, 180);
    const south = Math.max(anchorLat - halfLatDeg, -85);
    const north = Math.min(anchorLat + halfLatDeg, 85);
    const anchor = { lat: anchorLat, lng: anchorLng };
    const items = index.getClusters([west, south, east, north], clusterZoom);
    const groupList: {
      id: number;
      lng: number;
      lat: number;
      count: number;
      imgs: string[];
      d: number;
    }[] = [];
    const singleList: { pin: ArPin; d: number }[] = [];
    for (const f of items) {
      const [lng, lat] = f.geometry.coordinates as [number, number];
      const d = distanceMeters(anchor, { lat, lng });
      if ("cluster" in f.properties && f.properties.cluster) {
        const cp = f.properties as ClusterProperties & {
          imgs: string[];
        };
        groupList.push({
          id: cp.cluster_id,
          lng,
          lat,
          count: cp.point_count,
          imgs: cp.imgs,
          d,
        });
      } else {
        const pin = pins[(f.properties as { i: number }).i];
        if (pin) singleList.push({ pin, d });
      }
    }
    // Safety cap for a very dense street-level screen: nearest to the centre first.
    const budget = Math.max(MAX_MARKERS - groupList.length, 0);
    const shown =
      singleList.length > budget
        ? singleList.sort((a, b) => a.d - b.d).slice(0, budget)
        : singleList;
    const singlePins = shown.map((x) => x.pin);
    // The selected pin always has its own marker, even inside a group.
    const picked = selectedId
      ? pins.find((p) => p.id === selectedId)
      : undefined;
    if (picked && !singlePins.includes(picked)) singlePins.push(picked);
    return { singles: singlePins, groups: groupList };
  }, [
    index,
    pins,
    anchorLat,
    anchorLng,
    halfLatDeg,
    halfLngDeg,
    clusterZoom,
    selectedId,
  ]);

  const openGroup = useCallback(
    (id: number) => {
      const g = groups.find((x) => x.id === id);
      if (!g) return;
      const z = Math.min(index.getClusterExpansionZoom(id) + 0.3, 19);
      camera.current?.setCamera({
        centerCoordinate: [g.lng, g.lat],
        zoomLevel: z,
        animationDuration: 650,
        animationMode: "easeTo",
      });
    },
    [groups, index],
  );

  const mpp = metersPerPixel(fix?.lat ?? center.lat, zoom);
  // Murals group the same way as drops (own index, so a billboard never mixes
  // the two marker languages): zoomed out, nearby frames become a purple
  // billboard of their covers; tap to zoom in until it opens up.
  const muralIndex = useMemo(() => {
    const sc = new Supercluster<{ i: number; imgs: string[] }, { imgs: string[] }>({
      radius: CLUSTER_RADIUS,
      maxZoom: CLUSTER_MAX_ZOOM,
      minPoints: 2,
      map: (p) => ({ imgs: [...p.imgs] }),
      reduce: (acc, p) => {
        for (const u of p.imgs) if (acc.imgs.length < 4 && !acc.imgs.includes(u)) acc.imgs.push(u);
      },
    });
    sc.load(
      (murals ?? []).map((m, i) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [m.longitude, m.latitude] },
        properties: { i, imgs: [m.coverUrl] },
      })),
    );
    return sc;
  }, [murals]);

  const { muralSingles, muralGroups } = useMemo(() => {
    if (!murals?.length) return { muralSingles: [] as AreaMural[], muralGroups: [] as { id: number; lng: number; lat: number; count: number; imgs: string[] }[] };
    const anchor = { lat: anchorLat, lng: anchorLng };
    const items = muralIndex.getClusters(
      [Math.max(anchorLng - halfLngDeg, -180), Math.max(anchorLat - halfLatDeg, -85), Math.min(anchorLng + halfLngDeg, 180), Math.min(anchorLat + halfLatDeg, 85)],
      clusterZoom,
    );
    const groupList: { id: number; lng: number; lat: number; count: number; imgs: string[] }[] = [];
    const singleList: { m: AreaMural; d: number }[] = [];
    for (const f of items) {
      const [lng, lat] = f.geometry.coordinates as [number, number];
      if ("cluster" in f.properties && f.properties.cluster) {
        const cp = f.properties as ClusterProperties & { imgs: string[] };
        groupList.push({ id: cp.cluster_id, lng, lat, count: cp.point_count, imgs: cp.imgs });
      } else {
        const m = murals[(f.properties as { i: number }).i];
        if (m) singleList.push({ m, d: distanceMeters(anchor, { lat, lng }) });
      }
    }
    // Same budget idea as pins: only the murals nearest the view are real views.
    const shown = singleList.sort((a, b) => a.d - b.d).slice(0, MAX_MURAL_MARKERS).map((x) => x.m);
    // The selected mural always has its own frame, even inside a group.
    const picked = selectedMuralId ? murals.find((m) => m.id === selectedMuralId) : undefined;
    if (picked && !shown.includes(picked)) shown.push(picked);
    return { muralSingles: shown, muralGroups: groupList };
  }, [murals, muralIndex, anchorLat, anchorLng, halfLatDeg, halfLngDeg, clusterZoom, selectedMuralId]);

  const openMuralGroup = useCallback(
    (id: number) => {
      const g = muralGroups.find((x) => x.id === id);
      if (!g) return;
      camera.current?.setCamera({
        centerCoordinate: [g.lng, g.lat],
        zoomLevel: Math.min(muralIndex.getClusterExpansionZoom(id) + 0.3, 19),
        animationDuration: 650,
        animationMode: "easeTo",
      });
    },
    [muralGroups, muralIndex],
  );


  return (
    <MapView
      style={StyleSheet.absoluteFill}
      styleURL={styleURL}
      onDidFinishLoadingStyle={() => {
        styleLoaded.current = styleURL;
      }}
      onMapLoadingError={() => {
        // Tile errors fire this too: only act when the custom style itself never finished.
        if (styleURL !== shown.fallbackStyleURL && styleLoaded.current !== styleURL) {
          setBadStyle(styleURL);
          void queryClient.invalidateQueries({ queryKey: ["layers"] });
          void queryClient.invalidateQueries({ queryKey: ["mapBase"] });
        }
      }}
      logoEnabled={false}
      // Hidden by product decision (2026-10-06), knowing Mapbox's terms ask
      // for visible attribution — revisit if Mapbox flags the account.
      attributionEnabled={false}
      scaleBarEnabled={false}
      compassEnabled={false}
      pitchEnabled={is3d}
      onPress={() => onSelect(null)}
      onCameraChanged={(s) => {
        // Fires every frame while the camera moves, so no state here: markers
        // and groups are recomputed once the camera settles (onMapIdle).
        // Any touch while compass mode is on turns it off (product rule).
        if (s.gestures.isGestureActive && headingUp != null) onCompassGesture?.();
        if (s.gestures.isGestureActive && following) {
          lostFollowAt.current = Date.now();
          onUserPan();
        }
      }}
      onMapIdle={(s) => {
        // Pinch-zoom also counts as a gesture and drops follow; if the camera
        // is still on you, it was only a zoom — keep following (and, in
        // compass mode, the smooth native compass camera) at the new zoom.
        if (!following && fix && Date.now() - lostFollowAt.current < 4000) {
          const [clng, clat] = s.properties.center as [number, number];
          if (distanceMeters({ lng: clng, lat: clat }, fix) < 40) {
            lostFollowAt.current = 0;
            onRefollow?.();
          }
        }
        const z = s.properties.zoom;
        // Always take a zoom that changes the grouping level, however small the change.
        setZoom((prev) =>
          Math.abs(z - prev) >= ZOOM_STEP || Math.floor(prev) !== Math.floor(z)
            ? z
            : prev,
        );
        const [lng, lat] = s.properties.center as [number, number];
        setView((prev) =>
          prev &&
          Math.abs(prev.lat - lat) < SPLIT_GRID &&
          Math.abs(prev.lng - lng) < SPLIT_GRID
            ? prev
            : { lat, lng },
        );
        onViewportIdle?.({ lat, lng }, z, s.properties.heading ?? 0);
        const b = s.properties.bounds as { ne: [number, number]; sw: [number, number] } | undefined;
        if (b) onBoundsIdle?.({ n: b.ne[1], e: b.ne[0], s: b.sw[1], w: b.sw[0] });
      }}
    >
      {/* Other designed layers that are on: their drawings over the look (no style reload). */}
      {shown.overlays.map((d) => (
        <Style key={d.ns} json={{ sources: d.sources, layers: d.layers } as never} />
      ))}
      <Camera
        ref={camera}
        defaultSettings={{
          centerCoordinate: [(fix ?? center).lng, (fix ?? center).lat],
          zoomLevel: 16.4,
          pitch: is3d ? 48 : 0,
          heading: is3d ? -14 : 0,
        }}
        // Zoom all the way out to the whole world; pins group into
        // billboards, so a world view stays a few dozen views.
        minZoomLevel={1}
        maxZoomLevel={19.5}
        followUserLocation={nativeCompass}
        followUserMode={UserTrackingMode.FollowWithHeading}
        onUserTrackingModeChange={(e) => {
          // A gesture dropped native follow → same as panning away.
          // A gesture dropped native follow → same as panning away (not our own refollow toggle).
          if (nativeCompass && !refollow && !e.nativeEvent.payload.followUserLocation) {
            lostFollowAt.current = Date.now();
            onUserPan();
          }
        }}
      />
      {/* Invisible: gives the native follow camera its location; we draw our own puck. */}
      {overlay}
      {nativeCompass && <LocationPuck visible={false} puckBearingEnabled puckBearing="heading" />}
      {fix && (
        <MarkerView
          coordinate={[fix.lng, fix.lat]}
          anchor={{ x: 0.5, y: 0.5 }}
          allowOverlap
          allowOverlapWithPuck
        >
          <UserAccuracy fix={fix} metersPerPixel={mpp} />
        </MarkerView>
      )}
      {groups.map((g) => (
        <MarkerView
          key={`g-${g.id}`}
          coordinate={[g.lng, g.lat]}
          anchor={{ x: 0.5, y: 1 }}
          allowOverlap
        >
          <ClusterBillboard
            id={g.id}
            count={g.count}
            images={g.imgs}
            onPress={openGroup}
          />
        </MarkerView>
      ))}
      {muralGroups.map((g) => (
        <MarkerView key={`mg-${g.id}`} coordinate={[g.lng, g.lat]} anchor={{ x: 0.5, y: 1 }} allowOverlap>
          <ClusterBillboard id={g.id} count={g.count} images={g.imgs} onPress={openMuralGroup} tone="mural" />
        </MarkerView>
      ))}
      {muralSingles.map((m) => (
        <MarkerView
          key={`mural-${m.id}`}
          coordinate={[m.longitude, m.latitude]}
          anchor={{ x: 0.5, y: 1 }}
          allowOverlap
          isSelected={m.id === selectedMuralId}
        >
          <MuralMarker mural={m} dailyLimit={muralDailyLimit} selected={m.id === selectedMuralId} onSelect={(id) => onSelectMural?.(id)} />
        </MarkerView>
      ))}
      {singles.map((pin) => (
        <MarkerView
          key={pin.id}
          coordinate={[pin.lng, pin.lat]}
          anchor={{ x: 0.5, y: 1 }}
          allowOverlap
          isSelected={pin.id === selectedId}
        >
          <PinMarker
            pin={pin}
            selected={pin.id === selectedId}
            inRange={
              fix ? distanceMeters(fix, pin) <= AR_CAPTURE_RADIUS : false
            }
            onSelect={onSelect}
          />
        </MarkerView>
      ))}
      {fix && (
        // `isSelected` lifts a view annotation above the others: pins bunched
        // around the user must never cover where they are.
        <MarkerView
          coordinate={[fix.lng, fix.lat]}
          anchor={{ x: 0.5, y: 0.5 }}
          allowOverlap
          allowOverlapWithPuck
          isSelected
        >
          {/* Heading-up: the map already faces your heading, so the cone points straight up. */}
          <LivePuck fix={fix} enabled={headingOn} faceUp={headingUp != null && following} />
        </MarkerView>
      )}
    </MapView>
  );
});

/**
 * Your location arrow, the only part of the map that follows the compass. It reads the compass
 * itself, so a compass tick (up to 10 a second) redraws this arrow, not the whole map screen.
 */
function LivePuck({ fix, enabled, faceUp }: { fix: GeoFix; enabled: boolean; faceUp: boolean }) {
  const { heading } = useHeading(enabled);
  // Heading-up: the map already faces your heading, so the cone points straight up.
  return <UserPuck fix={fix} heading={faceUp ? 0 : heading} />;
}
