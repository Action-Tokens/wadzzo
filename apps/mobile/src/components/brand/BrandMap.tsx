import { Camera, MapView, MarkerView } from "@rnmapbox/maps";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { Check, ChevronDown, ChevronUp, Map as MapIcon } from "lucide-react-native";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import Supercluster, { type ClusterProperties } from "supercluster";

import { ClusterBillboard } from "~/components/map/ClusterBillboard";
import { PinMarker } from "~/components/map/PinMarker";
import { Skeleton } from "~/components/ui/Skeleton";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { DEFAULT_MAP, mapStyleUrl } from "~/lib/ar/activeMap";
import { fitFor, pictureAtFor, type BrandMap } from "~/lib/ar/brandMap";
import { distanceMeters } from "~/lib/ar/geo";
import { useFeedback } from "~/lib/ar/feedback";
import { defaultMapPicture, forgetPicture, useMapPicture, type PictureAt } from "~/lib/ar/mapPicture";
import type { ArPin, Coords } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

/**
 * A brand's drops on a map (docs/05-screens, brand page): the page's hero (still) and its
 * full-screen map (pan / zoom, tap a drop). Only this brand's live drops, on the map picked with
 * the map picker.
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

const GAP = 6;
/** The glass pill's padding around the column. */
const PAD = 5;
const CHEVRON_H = 22;

/**
 * The brand's maps as picture tiles in a glass pill (the map's right side, top to bottom): Default
 * and each of the brand's own maps, the open one ringed and ticked. Past `visible` tiles the
 * column scrolls, with chevrons that jump to its top and bottom. Nothing when the brand has no
 * maps of its own (Default is all there is).
 */
export function BrandMapPicker({
  brandMap,
  size,
  showNames = false,
  visible = 4,
  onPick,
}: {
  brandMap: BrandMap;
  size: number;
  /** The map's name on each tile (big enough tiles only). */
  showNames?: boolean;
  visible?: number;
  onPick?: (id: string) => void;
}) {
  const { c, theme } = useColors();
  const scroller = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const [edge, setEdge] = useState({ top: true, bottom: false });
  // The tapped map's name, briefly, beside its tile (tiles too small for names): fades in, then out.
  const [flash, setFlash] = useState<{ key: number; name: string; count: number | undefined; y: number } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(t);
  }, [flash]);
  // The column sits in a glass pill: its ends follow the tiles' corners, PAD around them.
  const pill = { padding: PAD, gap: 4, alignItems: "center" as const, borderRadius: Math.round(size * 0.26) + PAD };
  if (brandMap.mapsLoading)
    return (
      <Glass style={pill}>
        {[0, 1].map((i) => (
          <Skeleton key={i} style={{ width: size, height: size, borderRadius: Math.round(size * 0.26) }} />
        ))}
      </Glass>
    );
  if (brandMap.maps.length === 0) return null;
  const many = brandMap.maps.length + 1 > visible;
  const pick = (id: string, index: number, name: string) => {
    brandMap.setMapId(id);
    onPick?.(id);
    if (showNames) return;
    // The tile's middle, in the pill's coordinates: padding, the up chevron, the tiles above, the scroll.
    const y = PAD + (many ? CHEVRON_H + 4 : 0) + index * (size + GAP) - scrollY.current + size / 2;
    setFlash({ key: Date.now(), name, count: brandMap.counts[id], y });
  };
  const halo = { textShadowColor: c("ar-bg", 0.9), textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } };
  return (
    <View>
      {flash && (
        <Animated.View
          key={flash.key}
          pointerEvents="none"
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(420)}
          style={{ position: "absolute", right: size + PAD * 2 + 10, top: flash.y - 17, width: 200, alignItems: "flex-end" }}
        >
          <Text numberOfLines={1} className="text-[13px] font-semibold" style={[{ color: c("ar-text") }, halo]}>
            {flash.name}
          </Text>
          {flash.count !== undefined && (
            <Text className="font-hud text-[10.5px]" style={[{ color: c("ar-text-dim") }, halo]}>
              {`${flash.count} ${flash.count === 1 ? "drop" : "drops"}`}
            </Text>
          )}
        </Animated.View>
      )}
    <Glass style={pill}>
      {many && <ColumnChevron up disabled={edge.top} onPress={() => scroller.current?.scrollTo({ y: 0, animated: true })} />}
      <ScrollView
        ref={scroller}
        style={{ flexGrow: 0, maxHeight: many ? visible * size + (visible - 1) * GAP : undefined }}
        contentContainerStyle={{ gap: GAP }}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        scrollEventThrottle={64}
        onScroll={(e) => {
          const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
          scrollY.current = contentOffset.y;
          const top = contentOffset.y <= 2;
          const bottom = contentOffset.y + layoutMeasurement.height >= contentSize.height - 2;
          setEdge((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
        }}
        accessibilityRole="radiogroup"
        accessibilityLabel="Map"
      >
        <MiniMap
          size={size}
          showName={showNames}
          name="Default"
          count={brandMap.counts[DEFAULT_MAP]}
          thumbnailUrl={defaultMapPicture(brandMap.pictureAt, theme)}
          on={brandMap.mapId === DEFAULT_MAP}
          onPick={() => pick(DEFAULT_MAP, 0, "Default")}
        />
        {brandMap.maps.map((m, i) => (
          <MiniMap
            key={m.id}
            size={size}
            showName={showNames}
            name={m.name}
            count={brandMap.counts[m.id]}
            thumbnailUrl={m.thumbnailUrl}
            styleUrl={mapStyleUrl(m, theme)}
            at={brandMap.pictureAt}
            live={m.isLive}
            on={brandMap.mapId === m.id}
            onPick={() => pick(m.id, i + 1, m.name)}
          />
        ))}
      </ScrollView>
      {many && <ColumnChevron disabled={edge.bottom} onPress={() => scroller.current?.scrollToEnd({ animated: true })} />}
    </Glass>
    </View>
  );
}

/** Jumps the map column to its top (up) or bottom; dimmed when it's already there. */
function ColumnChevron({ up = false, disabled, onPress }: { up?: boolean; disabled: boolean; onPress: () => void }) {
  const { c } = useColors();
  const Icon = up ? ChevronUp : ChevronDown;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={up ? "First maps" : "Last maps"}
      accessibilityState={{ disabled }}
      style={{ opacity: disabled ? 0.35 : 1 }}
    >
      <View style={{ width: 24, height: CHEVRON_H, alignItems: "center", justifyContent: "center" }}>
        <Icon size={16} strokeWidth={2.4} color={c("ar-text")} />
      </View>
    </Pressable>
  );
}

function MiniMap({
  size,
  showName,
  name,
  count,
  thumbnailUrl,
  styleUrl = null,
  at = null,
  live = false,
  on,
  onPick,
}: {
  size: number;
  showName: boolean;
  name: string;
  count: number | undefined;
  thumbnailUrl?: string | null;
  /** The published style: drawn into a picture when there's no thumbnail. */
  styleUrl?: string | null;
  at?: PictureAt | null;
  live?: boolean;
  on: boolean;
  onPick: () => void;
}) {
  const { c } = useColors();
  const { tap } = useFeedback();
  const { src, drawing } = useMapPicture({ thumbnailUrl, styleUrl, at });
  const [failed, setFailed] = useState<string | null>(null);
  const picture = src && failed !== src ? src : null;
  const label = `${name}${live ? ", live" : ""}${count === undefined ? "" : `, ${count} ${count === 1 ? "drop" : "drops"}`}`;
  return (
    <Pressable
      onPress={() => {
        tap();
        onPick();
      }}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.26),
          borderWidth: 2,
          overflow: "hidden",
          borderColor: on ? c("ar-green-hot") : "rgba(255,255,255,0.85)",
          backgroundColor: c("ar-bg"),
        }}
      >
        {picture ? (
          <>
            <Skeleton style={[StyleSheet.absoluteFill, { borderRadius: 0 }]} />
            <Image
              source={{ uri: picture }}
              style={{ width: "100%", height: "100%" }}
              contentFit="cover"
              transition={250}
              onError={() => {
                if (styleUrl && picture !== thumbnailUrl) forgetPicture(styleUrl, at);
                setFailed(picture);
              }}
            />
          </>
        ) : drawing ? (
          <Skeleton style={[StyleSheet.absoluteFill, { borderRadius: 0 }]} />
        ) : (
          <LinearGradient colors={[c("ar-green", 0.3), c("ar-bg")]} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <MapIcon size={16} strokeWidth={2} color={c("ar-green-hot")} />
          </LinearGradient>
        )}
        {/* The name on a dark strip, readable over any map. */}
        {showName && (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 3, paddingVertical: 2, backgroundColor: "rgba(0,0,0,0.6)" }}>
          <Text numberOfLines={1} className="text-center text-[9px] font-semibold" style={{ color: "#fff" }}>
            {name}
          </Text>
        </View>
        )}
        {live && <View style={{ position: "absolute", top: 4, left: 4, width: 7, height: 7, borderRadius: 4, backgroundColor: c("ar-green-hot"), borderWidth: 1, borderColor: "#000" }} />}
        {on && (
          <View style={{ position: "absolute", top: 3, right: 3, width: 14, height: 14, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: c("ar-green-hot") }}>
            <Check size={10} strokeWidth={3.5} color="#000" />
          </View>
        )}
      </View>
    </Pressable>
  );
}

/** "No drops on this map yet", over the map. */
export function NoBrandDrops() {
  const { c } = useColors();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
      <Glass style={{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <MapIcon size={14} strokeWidth={2.2} color={c("ar-green-hot")} />
        <Text className="text-[12.5px] font-semibold text-ar-text">No drops on this map yet</Text>
      </Glass>
    </View>
  );
}

/**
 * The brand page's hero: its drops on the picked map, still (the page scrolls over it), with
 * the top buttons (back, expand, share: the page's) and the map column on the right (a tapped
 * tile's name shows beside it for a moment). Tapping it opens the
 * full-screen map.
 */
/** How far the hero's foot fades into the page, and the curve it fades along. */
const FADE_H = 140;
/** Drop markers hang above their point (~56 px): the fit keeps them clear of the top buttons. */
const MARKER_H = 56;
const FADE_STOPS = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1];
/** Smoothstep: starts and ends gently, so neither end of the fade shows a line. */
const ease = (t: number) => t * t * (3 - 2 * t);

/** The hero's map tiles: four (+ chevrons + the pill's padding, 232 px) fit between its top buttons and the avatar line (238 px). */
const TILE = 38;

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
          // Clear of the top buttons, the map column and the avatar at the bottom.
          padding={{ top: topInset + 56 + MARKER_H, right: brandMap.maps.length > 0 ? TILE + 40 : 40, bottom: FADE_H * 0.7, left: 40 }}
        />
      )}
      {empty && <NoBrandDrops />}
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
      {/* The map column: right side, centred between the top buttons and the avatar line. */}
      <View style={{ position: "absolute", right: 12, top: topInset + 62, bottom: 50, justifyContent: "center" }}>
        <BrandMapPicker brandMap={brandMap} size={TILE} />
      </View>
    </View>
  );
});

/**
 * The hero while the brand loads: the map's shape with its fade, the top bar (the page's: a
 * working back button) and the map column's pill with two tiles, so nothing moves when it lands.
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
      <View style={{ position: "absolute", right: 12, top: topInset + 62, bottom: 50, justifyContent: "center" }}>
        <Glass style={{ padding: PAD, gap: GAP, borderRadius: Math.round(TILE * 0.26) + PAD }}>
          {[0, 1].map((i) => (
            <View key={i} style={{ width: TILE, height: TILE, borderRadius: Math.round(TILE * 0.26), backgroundColor: c("ar-text", 0.08) }} />
          ))}
        </Glass>
      </View>
    </View>
  );
}
