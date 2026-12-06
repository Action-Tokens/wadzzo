import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Check, Eye, EyeOff, Layers, Map as MapIcon, MapPin } from "lucide-react-native";
import { createElement, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BrandAvatar } from "~/components/brand/BrandAvatar";
import { BottomSheet } from "~/components/ui/BottomSheet";
import { Skeleton } from "~/components/ui/Skeleton";
import { Text } from "~/components/ui/Text";
import { DEFAULT_MAP, mapStyleUrl, setActiveMap, useActiveMap, type ViewerMap } from "~/lib/ar/activeMap";
import { useFeedback } from "~/lib/ar/feedback";
import { chipLabels, layerIcon, useMapLayer } from "~/lib/ar/layers";
import { defaultMapPicture, forgetPicture, useMapPicture, type PictureAt } from "~/lib/ar/mapPicture";
import type { ArMapLayer } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

/**
 * The map rail's Maps & layers button and its sheet, as on the web (wadzzoAR
 * `components/map/LayerSheet.tsx`, docs/layers): which map the fan looks at (Default or a
 * published custom map, as picture cards), then the open map's layers with an eye on each
 * (regular drops included), and one Show all / Hide all. The badge counts layers on.
 */
export function LayerSheetButton({
  layers,
  loaded,
  regularCount,
  at,
}: {
  /** The open map's layers near the fan (`useMapLayers`). */
  layers: ArMapLayer[];
  loaded: boolean;
  /** Drops not in any layer, for the Regular drops row. */
  regularCount: number;
  /** Where the map is looking: the map cards are drawn there. */
  at: PictureAt | null;
}) {
  const { c } = useColors();
  const { tap } = useFeedback();
  const [open, setOpen] = useState(false);
  const on = useMapLayer((s) => s.view.layers.length);
  return (
    <>
      <Pressable
        onPress={() => {
          tap();
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={on ? `Maps and layers, ${on} ${on === 1 ? "layer" : "layers"} on` : "Maps and layers"}
        className="h-11 w-11 items-center justify-center"
      >
        <Layers size={18} strokeWidth={2.1} color={on ? c("ar-green-hot") : c("ar-text-dim")} />
        {on > 0 && (
          <View
            style={{ position: "absolute", top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: c("ar-green-hot") }}
          >
            <Text className="font-hud text-[9px] font-bold" style={{ color: "#000" }}>
              {on}
            </Text>
          </View>
        )}
      </Pressable>
      <LayerSheet open={open} onClose={() => setOpen(false)} layers={layers} loaded={loaded} regularCount={regularCount} at={at} />
    </>
  );
}

const SECTION = "font-hud text-[10px] font-semibold uppercase tracking-[2px] text-ar-faint";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function LayerSheet({
  open,
  onClose,
  layers,
  loaded,
  regularCount,
  at,
}: {
  open: boolean;
  onClose: () => void;
  layers: ArMapLayer[];
  loaded: boolean;
  regularCount: number;
  at: PictureAt | null;
}) {
  const active = useActiveMap();
  const mapName = active.map?.name ?? "Default";
  return (
    <BottomSheet open={open} onClose={onClose}>
      <View className="pb-3 pt-1">
        <Text className="font-hud px-5 text-[16px] font-bold text-ar-text" accessibilityRole="header">
          Maps & layers
        </Text>
        <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ paddingBottom: 4 }}>
          <Text className={`${SECTION} mt-4 px-5`}>Maps</Text>
          {active.loading ? <MapCardsSkeleton /> : <MapCards active={active.id} maps={active.maps} at={at} />}
          <OpenMapLayers
            mapName={active.loading ? null : mapName}
            layers={layers}
            loading={active.loading || !loaded}
            regular={regularCount}
          />
        </ScrollView>
      </View>
    </BottomSheet>
  );
}

export const CARD_W = 112;
export const CARD_H = Math.round((CARD_W * 104) / 160);

/** Default and the published maps, as picture cards in a row; tap one to open it. */
function MapCards({ active, maps, at }: { active: string; maps: ViewerMap[]; at: PictureAt | null }) {
  const { theme } = useColors();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 10, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 4 }}
      accessibilityRole="radiogroup"
      accessibilityLabel="Map"
    >
      <MapCard
        name="Default"
        by="Your map"
        thumbnailUrl={defaultMapPicture(at, theme)}
        on={active === DEFAULT_MAP}
        onPick={() => setActiveMap(DEFAULT_MAP)}
      />
      {maps.map((m) => (
        <MapCard
          key={m.id}
          name={m.name}
          by={m.owner.kind === "brand" ? `by ${m.owner.name ?? "a brand"}` : "Wadzzo"}
          thumbnailUrl={m.thumbnailUrl}
          styleUrl={mapStyleUrl(m, theme)}
          at={at}
          live={m.isLive}
          on={active === m.id}
          onPick={() => setActiveMap(m.id)}
        />
      ))}
    </ScrollView>
  );
}

/** A map as a picture card (also the brand page's map picker). */
export function MapCard({
  name,
  by,
  thumbnailUrl,
  styleUrl = null,
  at = null,
  live,
  on,
  onPick,
}: {
  name: string;
  by: string;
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
  return (
    <Pressable
      onPress={() => {
        tap();
        onPick();
      }}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={live ? `${name}, live` : name}
      style={{ width: CARD_W }}
    >
      <View
        style={{ width: CARD_W, height: CARD_H, borderRadius: 12, borderWidth: 2, overflow: "hidden", borderColor: on ? c("ar-green-hot") : c("ar-line") }}
      >
        {picture ? (
          <>
            {/* Underneath: shows until the picture draws over it (no wait on onLoad). */}
            <Skeleton style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 0 }} />
            <Image
              source={{ uri: picture }}
              style={{ width: "100%", height: "100%" }}
              contentFit="cover"
              transition={250}
              onError={() => {
                // A drawn picture whose file was cleared: draw it again next time.
                if (styleUrl && picture !== thumbnailUrl) forgetPicture(styleUrl, at);
                setFailed(picture);
              }}
            />
          </>
        ) : drawing ? (
          <Skeleton style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 0 }} />
        ) : (
          <LinearGradient
            colors={[c("ar-green", 0.25), "transparent"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
          >
            <MapIcon size={20} strokeWidth={2} color={c("ar-green-hot")} />
          </LinearGradient>
        )}
        {live && (
          <View style={{ position: "absolute", top: 4, left: 4, borderRadius: 999, paddingHorizontal: 6, backgroundColor: "rgba(0,0,0,0.6)" }}>
            <Text className="font-hud text-[8.5px] font-bold tracking-wider" style={{ color: "#fff", lineHeight: 16 }}>
              LIVE
            </Text>
          </View>
        )}
        {on && (
          <View style={{ position: "absolute", top: 4, right: 4, width: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: c("ar-green-hot") }}>
            <Check size={11} strokeWidth={3.5} color="#000" />
          </View>
        )}
      </View>
      <Text numberOfLines={1} className="mt-1.5 text-[12px] font-semibold" style={{ color: on ? c("ar-text") : c("ar-text-dim") }}>
        {name}
      </Text>
      <Text numberOfLines={1} className="text-[10.5px] text-ar-faint">
        {by}
      </Text>
    </Pressable>
  );
}

export function MapCardsSkeleton({ count = 3 }: { count?: number } = {}) {
  return (
    <View accessibilityLabel="Loading maps" style={{ flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 4 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ width: CARD_W }}>
          <Skeleton style={{ width: CARD_W, height: CARD_H, borderRadius: 12 }} />
          <Skeleton style={{ marginTop: 8, height: 10, width: 72, borderRadius: 5 }} />
          <Skeleton style={{ marginTop: 5, height: 8, width: 48, borderRadius: 4 }} />
        </View>
      ))}
    </View>
  );
}

/**
 * The open map's layers: regular drops first, then brand layers; an eye on each. Skeleton rows
 * while they load (first open, or after switching maps); `mapName` is null until the maps are in.
 */
function OpenMapLayers({ mapName, layers, loading, regular }: { mapName: string | null; layers: ArMapLayer[]; loading: boolean; regular: number }) {
  const { c } = useColors();
  const view = useMapLayer((s) => s.view);
  const { toggleRegular, toggleLayer, setAll } = useMapLayer.getState();
  const ids = layers.map((l) => l.id);
  const allOn = view.regular && ids.every((id) => view.layers.includes(id));
  const noneOn = !view.regular && !view.layers.length;
  const label = chipLabels(layers);
  return (
    <View className="mt-5 px-5">
      <View className="h-7 flex-row items-center gap-2">
        {mapName ? (
          <Text numberOfLines={1} className={`${SECTION} min-w-0 flex-1`} accessibilityRole="header">
            Layers on {mapName}
          </Text>
        ) : (
          <View className="flex-1">
            <Skeleton style={{ height: 10, width: 112, borderRadius: 5 }} />
          </View>
        )}
        {!loading && (
          <Pressable onPress={() => setAll(!allOn, ids)} accessibilityRole="button" className="-mr-2 px-2 py-1">
            <Text className="font-hud text-[11px] font-semibold" style={{ color: c("ar-green-hot") }}>
              {allOn ? "Hide all" : "Show all"}
            </Text>
          </Pressable>
        )}
      </View>
      {loading ? (
        <LayerRowsSkeleton />
      ) : (
        <>
          <View className="mt-2 overflow-hidden rounded-2xl border" style={{ borderColor: c("ar-line") }}>
            <LayerRow
              on={view.regular}
              onToggle={toggleRegular}
              title="Regular drops"
              meta={[regular ? plural(regular, "drop") : "Drops not in any layer"]}
              badge={
                <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: c("ar-green", 0.2) }}>
                  <MapPin size={16} strokeWidth={2.2} color={c("ar-green-hot")} />
                </View>
              }
            />
            {layers.map((l) => (
              <LayerRow
                key={l.id}
                divider
                on={view.layers.includes(l.id)}
                onToggle={() => toggleLayer(l.id)}
                title={label(l)}
                brand={l.brand}
                brandImage={l.brandImage}
                meta={[plural(l.pinCount, "drop"), l.allMaps ? "All maps" : null]}
                badge={
                  <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: l.color }}>
                    {createElement(layerIcon(l.icon), { size: 16, strokeWidth: 2.4, color: "#fff" })}
                  </View>
                }
              />
            ))}
          </View>
          {(layers.length === 0 || noneOn) && (
            <Text className="pt-2.5 text-[12px] text-ar-dim">
              {noneOn ? "Everything is hidden, so the map shows no drops." : "No brand layers on this map near you yet."}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

function LayerRowsSkeleton() {
  const { c } = useColors();
  return (
    <View accessibilityLabel="Loading layers" className="mt-2 overflow-hidden rounded-2xl border" style={{ borderColor: c("ar-line") }}>
      {[0, 1, 2].map((i) => (
        <View key={i} className="flex-row items-center gap-3 px-3 py-2.5" style={i ? { borderTopWidth: 1, borderColor: c("ar-line") } : undefined}>
          <Skeleton style={{ width: 36, height: 36, borderRadius: 18 }} />
          <View className="flex-1 gap-1.5">
            <Skeleton style={{ height: 12, width: "55%", borderRadius: 6 }} />
            <Skeleton style={{ height: 9, width: "35%", borderRadius: 5 }} />
          </View>
          <Skeleton style={{ width: 32, height: 32, borderRadius: 16 }} />
        </View>
      ))}
    </View>
  );
}

/** A layer: its icon, name, brand · drops · All maps, and the eye that shows or hides it. */
function LayerRow({
  on,
  onToggle,
  title,
  brand,
  brandImage,
  meta,
  badge,
  divider,
}: {
  on: boolean;
  onToggle: () => void;
  title: string;
  brand?: string;
  brandImage?: string | null;
  meta: (string | null)[];
  badge: ReactNode;
  divider?: boolean;
}) {
  const { c } = useColors();
  const { tap } = useFeedback();
  return (
    <Pressable
      onPress={() => {
        tap();
        onToggle();
      }}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${brand ? `${title} by ${brand}` : title}: ${on ? "shown" : "hidden"}`}
      className="flex-row items-center gap-3 px-3 py-2.5"
      style={divider ? { borderTopWidth: 1, borderColor: c("ar-line") } : undefined}
    >
      <View style={{ opacity: on ? 1 : 0.45 }}>{badge}</View>
      <View className="min-w-0 flex-1" style={{ opacity: on ? 1 : 0.6 }}>
        <Text numberOfLines={1} className="text-[14px] font-semibold text-ar-text">
          {title}
        </Text>
        <View className="mt-0.5 flex-row items-center gap-1">
          {brand && (
            <>
              <BrandAvatar src={brandImage} style={{ width: 14, height: 14, borderRadius: 7, marginRight: 2 }} />
              <Text numberOfLines={1} className="shrink text-[11.5px] text-ar-dim">
                {brand}
              </Text>
              <Text className="text-[11.5px] text-ar-faint">·</Text>
            </>
          )}
          <Text className="text-[11.5px] text-ar-faint">{meta.filter(Boolean).join(" · ")}</Text>
        </View>
      </View>
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 16,
          alignItems: "center",
          justifyContent: "center",
          ...(on ? { backgroundColor: c("ar-green-hot") } : { borderWidth: 1, borderColor: c("ar-line-bright") }),
        }}
      >
        {on ? <Eye size={16} strokeWidth={2.2} color="#000" /> : <EyeOff size={16} strokeWidth={2.2} color={c("ar-text-faint")} />}
      </View>
    </Pressable>
  );
}
