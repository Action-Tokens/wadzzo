import { Camera, MapView, MarkerView } from "@rnmapbox/maps";
import { LinearGradient } from "expo-linear-gradient";
import { Map as MapIcon, Maximize2 } from "lucide-react-native";
import { useMemo, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { PinMarker } from "~/components/map/PinMarker";
import { Skeleton } from "~/components/ui/Skeleton";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { DEFAULT_MAP } from "~/lib/ar/activeMap";
import { fitFor, type BrandMap } from "~/lib/ar/brandMap";
import { useFeedback } from "~/lib/ar/feedback";
import type { Coords } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

/**
 * A brand's drops on a map (docs/05-screens, brand page): the page's hero (still) and its
 * full-screen map (pan / zoom, tap a drop). Only this brand's live drops, on the map picked with
 * the chips.
 */

const noop = () => undefined;

export function BrandPinsMap({
  brandMap,
  fallback,
  interactive,
  selectedId = null,
  onSelect = noop,
  padding = 48,
  onPress,
}: {
  brandMap: BrandMap;
  /** Where to look when the brand has no drops on this map. */
  fallback: Coords;
  interactive: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Space kept around the drops when fitting them in. */
  padding?: number | { top: number; right: number; bottom: number; left: number };
  onPress?: () => void;
}) {
  const fit = useMemo(() => fitFor(brandMap.pins, fallback), [brandMap.pins, fallback]);
  const pad = typeof padding === "number" ? { top: padding, right: padding, bottom: padding, left: padding } : padding;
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
    >
      <Camera
        minZoomLevel={1}
        maxZoomLevel={19}
        animationDuration={interactive ? 600 : 0}
        animationMode="easeTo"
        {...(fit.kind === "bounds"
          ? { bounds: { ne: fit.ne, sw: fit.sw, paddingTop: pad.top, paddingRight: pad.right, paddingBottom: pad.bottom, paddingLeft: pad.left } }
          : { centerCoordinate: fit.center, zoomLevel: fit.zoom })}
      />
      {brandMap.pins.map((pin) => (
        <MarkerView key={pin.id} coordinate={[pin.lng, pin.lat]} anchor={{ x: 0.5, y: 1 }} allowOverlap>
          <PinMarker pin={pin} selected={pin.id === selectedId} inRange={false} onSelect={interactive ? onSelect : noop} />
        </MarkerView>
      ))}
    </MapView>
  );
}

/** Default and the brand's own maps; nothing when the brand has none. */
export function BrandMapChips({ brandMap }: { brandMap: BrandMap }) {
  const { c } = useColors();
  const { tap } = useFeedback();
  if (brandMap.maps.length === 0) return null;
  const chips = [{ id: DEFAULT_MAP, name: "Default", live: false }, ...brandMap.maps.map((m) => ({ id: m.id, name: m.name, live: m.isLive }))];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }} accessibilityRole="radiogroup" accessibilityLabel="Map">
      {chips.map((chip) => {
        const on = chip.id === brandMap.mapId;
        return (
          <Pressable
            key={chip.id}
            onPress={() => {
              tap();
              brandMap.setMapId(chip.id);
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={chip.live ? `${chip.name}, live` : chip.name}
          >
            <Glass
              style={{
                height: 30,
                borderRadius: 15,
                paddingHorizontal: 12,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                ...(on ? { backgroundColor: c("ar-green-hot"), borderColor: c("ar-green-hot") } : null),
              }}
            >
              {chip.live && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: on ? "#000" : c("ar-green-hot") }} />}
              <Text numberOfLines={1} className="text-[12px] font-semibold" style={{ color: on ? "#000" : c("ar-text"), maxWidth: 140 }}>
                {chip.name}
              </Text>
            </Glass>
          </Pressable>
        );
      })}
    </ScrollView>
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
 * the top buttons, the map chips and an expand button. Tapping it opens the full-screen map.
 */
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
  onExpand: () => void;
}) {
  const { c } = useColors();
  const empty = !brandMap.loading && brandMap.pins.length === 0;
  return (
    <View style={{ height, overflow: "hidden" }}>
      {brandMap.loading ? (
        <Skeleton style={[StyleSheet.absoluteFill, { borderRadius: 0 }]} />
      ) : (
        <BrandPinsMap
          brandMap={brandMap}
          fallback={fallback}
          interactive={false}
          onPress={onExpand}
          // Clear of the top buttons and the chips / avatar at the bottom.
          padding={{ top: topInset + 64, right: 40, bottom: 96, left: 40 }}
        />
      )}
      {empty && <NoBrandDrops />}
      {/* Fades into the page so the avatar and name sit on it. */}
      <LinearGradient pointerEvents="none" colors={[c("ar-bg", 0), c("ar-bg", 0.85), c("ar-bg")]} locations={[0, 0.7, 1]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 96 }} />
      <LinearGradient pointerEvents="none" colors={[c("ar-void", 0.55), c("ar-void", 0)]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: topInset + 64 }} />
      <View style={{ position: "absolute", left: 16, right: 16, top: topInset + 14 }}>{topBar}</View>
      <View style={{ position: "absolute", left: 0, right: 56, bottom: 52 }}>
        <BrandMapChips brandMap={brandMap} />
      </View>
      <Pressable onPress={onExpand} accessibilityRole="button" accessibilityLabel="Open the map full screen" style={{ position: "absolute", right: 16, bottom: 52 }}>
        <Glass style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" }}>
          <Maximize2 size={15} strokeWidth={2.2} color={c("ar-text")} />
        </Glass>
      </Pressable>
    </View>
  );
}
