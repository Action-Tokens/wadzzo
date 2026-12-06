import { Camera, MapView, MarkerView } from "@rnmapbox/maps";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { Check, ChevronDown, ChevronUp, Map as MapIcon } from "lucide-react-native";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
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
  const { theme } = useColors();
  const scroller = useRef<ScrollView>(null);
  const [edge, setEdge] = useState({ top: true, bottom: false });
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
  const pick = (id: string) => {
    brandMap.setMapId(id);
    onPick?.(id);
  };
  const many = brandMap.maps.length + 1 > visible;
  return (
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
          onPick={() => pick(DEFAULT_MAP)}
        />
        {brandMap.maps.map((m) => (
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
            onPick={() => pick(m.id)}
          />
        ))}
      </ScrollView>
      {many && <ColumnChevron disabled={edge.bottom} onPress={() => scroller.current?.scrollToEnd({ animated: true })} />}
    </Glass>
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
      <View style={{ width: 24, height: 22, alignItems: "center", justifyContent: "center" }}>
        <Icon size={16} strokeWidth={2.4} color={c("ar-text")} />
      </View>
    </Pressable>
  );
}

/** The open map's name and drop count, for tiles too small to carry names. */
export function OpenMapLabel({ brandMap }: { brandMap: BrandMap }) {
  const { c } = useColors();
  if (brandMap.maps.length === 0) return null;
  const n = brandMap.counts[brandMap.mapId];
  return (
    <Glass style={{ alignSelf: "flex-start", height: 28, borderRadius: 14, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 220 }}>
      <MapIcon size={12} strokeWidth={2.2} color={c("ar-green-hot")} />
      <Text numberOfLines={1} className="shrink text-[12px] font-semibold text-ar-text">
        {brandMap.map?.name ?? "Default"}
      </Text>
      {n !== undefined && !brandMap.pinsLoading && <Text className="font-hud text-[10.5px] text-ar-faint">{`${n} ${n === 1 ? "drop" : "drops"}`}</Text>}
    </Glass>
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
 * the top buttons (back, expand, share: the page's), the map column on the right and the open
 * map's name bottom-left. Tapping it opens the
 * full-screen map.
 */
/** The hero's map tiles: four (+ chevrons + the pill's padding, 232 px) fit between its top buttons and the avatar line (238 px). */
const TILE = 38;

export function BrandMapHero({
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
          onSelect={(pinId) => onExpand(pinId)}
          onPress={() => onExpand()}
          // Clear of the top buttons, the map column and the label / avatar at the bottom.
          padding={{ top: topInset + 64, right: brandMap.maps.length > 0 ? TILE + 40 : 40, bottom: brandMap.maps.length > 0 ? 96 : 72, left: 40 }}
        />
      )}
      {empty && <NoBrandDrops />}
      {/* Fades into the page so the avatar and name sit on it. */}
      <LinearGradient pointerEvents="none" colors={[c("ar-bg", 0), c("ar-bg", 0.85), c("ar-bg")]} locations={[0, 0.7, 1]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 56 }} />
      <LinearGradient pointerEvents="none" colors={[c("ar-void", 0.55), c("ar-void", 0)]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: topInset + 64 }} />
      <View style={{ position: "absolute", left: 16, right: 16, top: topInset + 14 }}>{topBar}</View>
      {/* The map column: right side, centred between the top buttons and the avatar line. */}
      <View style={{ position: "absolute", right: 12, top: topInset + 62, bottom: 50, justifyContent: "center" }}>
        <BrandMapPicker brandMap={brandMap} size={TILE} />
      </View>
      {/* Which map is open: bottom-left, just above the avatar. */}
      <View style={{ position: "absolute", left: 16, right: TILE + 40, bottom: 54 }}>
        <OpenMapLabel brandMap={brandMap} />
      </View>
    </View>
  );
}
