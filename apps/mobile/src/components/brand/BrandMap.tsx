import { Camera, MapView, MarkerView, Style } from "@rnmapbox/maps";
import { LinearGradient } from "expo-linear-gradient";
import { Map as MapIcon } from "lucide-react-native";
import { memo, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Supercluster, { type ClusterProperties } from "supercluster";

import { ClusterBillboard } from "~/components/map/ClusterBillboard";
import { LayerSheetButton } from "~/components/map/LayerSheet";
import { PinMarker } from "~/components/map/PinMarker";
import { Skeleton } from "~/components/ui/Skeleton";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { fitFor, pictureAtFor, type BrandMap } from "~/lib/ar/brandMap";
import { distanceMeters } from "~/lib/ar/geo";
import type { ArPin, Coords } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

/**
 * A brand's drops on a map (docs/05-screens, brand page): the page's hero (still) and its
 * full-screen map (pan / zoom, tap a drop). Only this brand's live drops, on its base look.
 */

/** As on the main map (MapCanvas): a safety cap on drop markers, and when groups stop forming. */
const MAX_MARKERS = 60;
const CLUSTER_RADIUS = 70;
const CLUSTER_MAX_ZOOM = 13;

type View3 = { lng: number; lat: number; zoom: number };

export function BrandPinsMap({
  brandMap,
  fallback,
  interactive,
  selectedId = null,
  onSelect,
  padding = 48,
  onPress,
}: {
  brandMap: BrandMap;
  /** Where to look when the brand has no drops on this map. */
  fallback: Coords;
  interactive: boolean;
  selectedId?: string | null;
  /** A drop tapped (the hero opens full screen on it). */
  onSelect: (id: string) => void;
  /** Space kept around the drops when fitting them in. */
  padding?: number | { top: number; right: number; bottom: number; left: number };
  /** The map itself tapped (not a drop); in the hero, a group too. */
  onPress?: () => void;
}) {
  const { pins } = brandMap;
  const camera = useRef<Camera>(null);
  const fit = useMemo(() => fitFor(pins, fallback), [pins, fallback]);
  const pad = typeof padding === "number" ? { top: padding, right: padding, bottom: padding, left: padding } : padding;
  // Where the camera settled last; until then, a guess from the drops' spread.
  const [settled, setSettled] = useState<View3 | null>(null);
  const view = settled ?? pictureAtFor(pins);
  const clusterZoom = Math.floor(view.zoom);

  // Grouped as on the main map: zoomed out, drops that would overlap share a billboard.
  const index = useMemo(() => {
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
      pins.map((pin, i) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [pin.lng, pin.lat] },
        properties: { i, imgs: pin.brandImageUrl ? [pin.brandImageUrl] : [] },
      })),
    );
    return sc;
  }, [pins]);

  const { singles, groups } = useMemo(() => {
    const items = index.getClusters([-180, -85, 180, 85], clusterZoom);
    const groupList: { id: number; lng: number; lat: number; count: number; imgs: string[] }[] = [];
    const singleList: { pin: ArPin; d: number }[] = [];
    for (const f of items) {
      const [lng, lat] = f.geometry.coordinates as [number, number];
      if ("cluster" in f.properties && f.properties.cluster) {
        const cp = f.properties as ClusterProperties & { imgs: string[] };
        groupList.push({ id: cp.cluster_id, lng, lat, count: cp.point_count, imgs: cp.imgs });
      } else {
        const pin = pins[(f.properties as { i: number }).i];
        if (pin) singleList.push({ pin, d: distanceMeters(view, pin) });
      }
    }
    // Nearest to the middle first when a close-up holds too many.
    const budget = Math.max(MAX_MARKERS - groupList.length, 0);
    const shown = (singleList.length > budget ? singleList.sort((x, y) => x.d - y.d).slice(0, budget) : singleList).map((x) => x.pin);
    const picked = selectedId ? pins.find((p) => p.id === selectedId) : undefined;
    if (picked && !shown.includes(picked)) shown.push(picked);
    return { singles: shown, groups: groupList };
    // `view` only matters through the cap; the snapped zoom drives the grouping.
  }, [index, pins, clusterZoom, selectedId, view.lat, view.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const openGroup = useCallback(
    (id: number) => {
      if (!interactive) return onPress?.();
      const g = groups.find((x) => x.id === id);
      if (!g) return;
      camera.current?.setCamera({
        centerCoordinate: [g.lng, g.lat],
        zoomLevel: Math.min(index.getClusterExpansionZoom(id) + 0.3, 19),
        animationDuration: 650,
        animationMode: "easeTo",
      });
    },
    [groups, index, interactive, onPress],
  );

  return (
    <MapView
      style={StyleSheet.absoluteFill}
      styleURL={brandMap.styleURL}
      logoEnabled={false}
      attributionEnabled={false}
      scaleBarEnabled={false}
      compassEnabled={false}
      scrollEnabled={interactive}
      zoomEnabled={interactive}
      rotateEnabled={interactive}
      pitchEnabled={false}
      onPress={onPress}
      onMapIdle={(st) => {
        const [lng, lat] = st.properties.center as [number, number];
        const zoom = st.properties.zoom;
        setSettled((prev) => (prev && Math.floor(prev.zoom) === Math.floor(zoom) && Math.abs(prev.lat - lat) < 0.01 && Math.abs(prev.lng - lng) < 0.01 ? prev : { lng, lat, zoom }));
      }}
    >
      <Camera
        ref={camera}
        minZoomLevel={1}
        maxZoomLevel={19}
        // Switching maps eases over to the new drops; the hero just jumps (it's still).
        animationDuration={interactive ? 600 : 0}
        animationMode="easeTo"
        {...(fit.kind === "bounds"
          ? { bounds: { ne: fit.ne, sw: fit.sw, paddingTop: pad.top, paddingRight: pad.right, paddingBottom: pad.bottom, paddingLeft: pad.left } }
          : { centerCoordinate: fit.center, zoomLevel: fit.zoom })}
      />
      {/* The other designed layers on: their drawings over the look (docs/layers). */}
      {brandMap.overlays.map((d) => (
        <Style key={d.ns} json={{ sources: d.sources, layers: d.layers } as never} />
      ))}
      {groups.map((g) => (
        <MarkerView key={`g-${g.id}`} coordinate={[g.lng, g.lat]} anchor={{ x: 0.5, y: 1 }} allowOverlap>
          <ClusterBillboard id={g.id} count={g.count} images={g.imgs} onPress={openGroup} />
        </MarkerView>
      ))}
      {singles.map((pin) => (
        <MarkerView key={pin.id} coordinate={[pin.lng, pin.lat]} anchor={{ x: 0.5, y: 1 }} allowOverlap isSelected={pin.id === selectedId}>
          <PinMarker pin={pin} selected={pin.id === selectedId} inRange={false} onSelect={onSelect} />
        </MarkerView>
      ))}
    </MapView>
  );
}

/**
 * The brand map's Layers button (docs/layers, brand pages): the fan map's sheet, on this brand's
 * layers. Nothing when the brand has no layers.
 */
export function BrandLayersButton({ brandMap }: { brandMap: BrandMap }) {
  const { layers } = brandMap;
  if (layers.chips.length === 0) return null;
  return (
    <LayerSheetButton
      glass
      layers={layers.chips}
      loaded={!brandMap.pinsLoading}
      regularCount={layers.regularCount}
      control={layers.control}
    />
  );
}

/** "No drops yet" (or every layer hidden), over the map. */
export function NoBrandDrops({ filtered = false }: { filtered?: boolean }) {
  const { c } = useColors();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
      <Glass style={{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <MapIcon size={14} strokeWidth={2.2} color={c("ar-green-hot")} />
        <Text className="text-[12.5px] font-semibold text-ar-text">{filtered ? "Every layer is hidden" : "No drops yet"}</Text>
      </Glass>
    </View>
  );
}

/**
 * The brand page's hero: its drops on its base look, still (the page scrolls over it), with
 * the top buttons (back, expand, share: the page's). Tapping it opens the full-screen map.
 */
/** How far the hero's foot fades into the page, and the curve it fades along. */
const FADE_H = 140;
/** Drop markers hang above their point (~56 px): the fit keeps them clear of the top buttons. */
const MARKER_H = 56;
const FADE_STOPS = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1];
/** Smoothstep: starts and ends gently, so neither end of the fade shows a line. */
const ease = (t: number) => t * t * (3 - 2 * t);


export const BrandMapHero = memo(function BrandMapHero({
  brandMap,
  fallback,
  height,
  topInset,
  topBar,
  onExpand,
}: {
  brandMap: BrandMap;
  fallback: Coords;
  height: number;
  topInset: number;
  /** Back / share, over the map. */
  topBar: ReactNode;
  /** Open the full-screen map (on a drop, when one was tapped). */
  onExpand: (pinId?: string) => void;
}) {
  const { c } = useColors();
  // Stable, so the markers (memoised) don't re-render with the page.
  const expand = useCallback(() => onExpand(), [onExpand]);
  const expandOn = useCallback((pinId: string) => onExpand(pinId), [onExpand]);
  const empty = !brandMap.loading && !brandMap.pinsLoading && brandMap.pins.length === 0;
  const filtered = brandMap.total > 0;
  return (
    <View style={{ height, overflow: "hidden" }}>
      {brandMap.loading ? (
        <Skeleton style={[StyleSheet.absoluteFill, { borderRadius: 0 }]} />
      ) : (
        <BrandPinsMap
          brandMap={brandMap}
          fallback={fallback}
          interactive={false}
          onSelect={expandOn}
          onPress={expand}
          // Clear of the top buttons and the avatar at the bottom.
          padding={{ top: topInset + 56 + MARKER_H, right: 40, bottom: FADE_H * 0.7, left: 40 }}
        />
      )}
      {empty && <NoBrandDrops filtered={filtered} />}
      {/* Fades into the page along an eased curve (no band where the map stops), so the avatar
          and name sit on the map's last light rather than on an edge. */}
      <LinearGradient
        pointerEvents="none"
        colors={FADE_STOPS.map((t) => c("ar-bg", ease(t))) as unknown as readonly [string, string, ...string[]]}
        locations={FADE_STOPS as unknown as readonly [number, number, ...number[]]}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: FADE_H }}
      />
      <LinearGradient pointerEvents="none" colors={[c("ar-void", 0.55), c("ar-void", 0)]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: topInset + 64 }} />
      <View style={{ position: "absolute", left: 16, right: 16, top: topInset + 14 }}>{topBar}</View>
      {/* Layers, under the top buttons on the right (as the fan map's rail). */}
      <View style={{ position: "absolute", right: 16, top: topInset + 14 + 44 }}>
        <BrandLayersButton brandMap={brandMap} />
      </View>
    </View>
  );
});

/**
 * The hero while the brand loads: the map's shape with its fade, the top bar (the page's: a
 * working back button), so nothing moves when it lands.
 */
export function BrandMapHeroSkeleton({ height, topInset, topBar }: { height: number; topInset: number; topBar: ReactNode }) {
  const { c } = useColors();
  return (
    <View style={{ height, overflow: "hidden" }}>
      <Skeleton style={[StyleSheet.absoluteFill, { borderRadius: 0 }]} />
      <LinearGradient
        pointerEvents="none"
        colors={FADE_STOPS.map((t) => c("ar-bg", ease(t))) as unknown as readonly [string, string, ...string[]]}
        locations={FADE_STOPS as unknown as readonly [number, number, ...number[]]}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: FADE_H }}
      />
      <View style={{ position: "absolute", left: 16, right: 16, top: topInset + 14 }}>{topBar}</View>
    </View>
  );
}
