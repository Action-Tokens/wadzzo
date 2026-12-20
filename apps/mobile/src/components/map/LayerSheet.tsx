import { Eye, EyeOff, Layers, Map as MapIcon, MapPin } from "lucide-react-native";
import { createElement, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BrandAvatar } from "~/components/brand/BrandAvatar";
import { BottomSheet } from "~/components/ui/BottomSheet";
import { Skeleton } from "~/components/ui/Skeleton";
import { Text } from "~/components/ui/Text";
import { useFeedback } from "~/lib/ar/feedback";
import { chipLabels, layerIcon, useMapLayer, type LayerView } from "~/lib/ar/layers";
import { Glass } from "~/components/ui/surfaces";
import type { ArMapLayer } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

/**
 * The map rail's Layers button and its sheet, as on the web (wadzzoAR
 * `components/map/LayerSheet.tsx`, docs/layers): the layers with an eye on each (regular drops
 * included), and one Show all / Hide all. A map icon marks a layer with its own map design:
 * turning it on changes how the map looks. The badge counts layers on.
 */
/**
 * Which layers are on, for a map other than the fan map (a brand page's; lib/ar/brandLayers).
 * Without it the sheet drives the fan map's own choice (`useMapLayer`).
 */
export type LayerControl = {
  view: LayerView;
  toggleRegular: () => void;
  toggleLayer: (id: string) => void;
  setAll: (on: boolean) => void;
  /** Each layer's brand under its name (off on a brand's own page: they're all its). */
  showBrand?: boolean;
};

export function LayerSheetButton({
  layers,
  loaded,
  regularCount,
  control,
  glass = false,
}: {
  /** The layers near the fan (`useMapLayers`). */
  layers: ArMapLayer[];
  loaded: boolean;
  /** Drops not in any layer, for the Regular drops row. */
  regularCount: number;
  control?: LayerControl;
  /** A round glass button of its own (over a map), not one of the rail's. */
  glass?: boolean;
}) {
  const { c } = useColors();
  const { tap } = useFeedback();
  const [open, setOpen] = useState(false);
  const fanOn = useMapLayer((s) => s.view.layers.length);
  const on = control ? control.view.layers.length : fanOn;
  const button = (
      <Pressable
        onPress={() => {
          tap();
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={on ? `Layers, ${on} on` : "Layers"}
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
  );
  return (
    <>
      {glass ? <Glass style={{ borderRadius: 22 }}>{button}</Glass> : button}
      <LayerSheet open={open} onClose={() => setOpen(false)} layers={layers} loaded={loaded} regularCount={regularCount} control={control} />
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
  control,
}: {
  open: boolean;
  onClose: () => void;
  layers: ArMapLayer[];
  loaded: boolean;
  regularCount: number;
  control?: LayerControl;
}) {
  return (
    <BottomSheet open={open} onClose={onClose}>
      <View className="pb-3 pt-1">
        <Text className="font-hud px-5 text-[16px] font-bold text-ar-text" accessibilityRole="header">
          Layers
        </Text>
        <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ paddingBottom: 4 }}>
          <MapLayers layers={layers} loading={!loaded} regular={regularCount} control={control} />
        </ScrollView>
      </View>
    </BottomSheet>
  );
}

/** Regular drops first, then brand layers; an eye on each. Skeleton rows while they load. */
function MapLayers({ layers, loading, regular, control }: { layers: ArMapLayer[]; loading: boolean; regular: number; control?: LayerControl }) {
  const { c } = useColors();
  const fanView = useMapLayer((s) => s.view);
  const fan = useMapLayer.getState();
  const view = control?.view ?? fanView;
  const toggleRegular = control?.toggleRegular ?? fan.toggleRegular;
  const toggleLayer = control?.toggleLayer ?? fan.toggleLayer;
  const setAll = (on: boolean, ids: readonly string[]) => (control ? control.setAll(on) : fan.setAll(on, ids));
  const showBrand = control?.showBrand ?? true;
  const ids = layers.map((l) => l.id);
  const allOn = view.regular && ids.every((id) => view.layers.includes(id));
  const noneOn = !view.regular && !view.layers.length;
  const label = chipLabels(layers);
  return (
    <View className="mt-4 px-5">
      <View className="h-7 flex-row items-center gap-2">
        <Text numberOfLines={1} className={`${SECTION} min-w-0 flex-1`} accessibilityRole="header">
          Show on the map
        </Text>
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
                title={showBrand ? label(l) : l.name}
                brand={showBrand ? l.brand : undefined}
                brandImage={showBrand ? l.brandImage : undefined}
                meta={[plural(l.pinCount, "drop")]}
                designed={Boolean(l.design)}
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
              {noneOn ? "Everything is hidden, so the map shows no drops." : "No brand layers near you yet."}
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

/**
 * A layer: its icon, name (with a map icon when it has its own map design), brand · drops, and
 * the eye that shows or hides it.
 */
function LayerRow({
  on,
  onToggle,
  title,
  brand,
  brandImage,
  meta,
  badge,
  divider,
  designed = false,
}: {
  on: boolean;
  onToggle: () => void;
  title: string;
  brand?: string;
  brandImage?: string | null;
  meta: (string | null)[];
  badge: ReactNode;
  divider?: boolean;
  /** Has its own map design: turning it on changes how the map looks. */
  designed?: boolean;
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
      accessibilityLabel={`${brand ? `${title} by ${brand}` : title}${designed ? " (changes the map's look)" : ""}: ${on ? "shown" : "hidden"}`}
      className="flex-row items-center gap-3 px-3 py-2.5"
      style={divider ? { borderTopWidth: 1, borderColor: c("ar-line") } : undefined}
    >
      <View style={{ opacity: on ? 1 : 0.45 }}>{badge}</View>
      <View className="min-w-0 flex-1" style={{ opacity: on ? 1 : 0.6 }}>
        <View className="flex-row items-center gap-1.5">
          <Text numberOfLines={1} className="shrink text-[14px] font-semibold text-ar-text">
            {title}
          </Text>
          {designed && <MapIcon size={13} strokeWidth={2.2} color={c("ar-green-hot")} />}
        </View>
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
