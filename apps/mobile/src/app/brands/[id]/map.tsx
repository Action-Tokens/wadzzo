import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandAvatar } from "~/components/brand/BrandAvatar";
import { BrandMapCards, BrandPinsMap, NoBrandDrops } from "~/components/brand/BrandMap";
import { PinSheet } from "~/components/map/PinSheet";
import { BackButton } from "~/components/shell/ScreenHeader";
import { Skeleton } from "~/components/ui/Skeleton";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { useBrandQuery } from "~/lib/api/queries";
import { useBrandMap, WORLD_VIEW } from "~/lib/ar/brandMap";
import { useGeolocation } from "~/lib/ar/location";
import type { ArPin, TravelMode } from "~/lib/ar/types";
import { useSession } from "~/lib/auth/session";

/**
 * A brand's drops, full screen (from the brand page's map): pan and zoom, switch maps with the
 * map cards, tap a drop for its sheet (capture, directions). Only this brand's live drops; the map
 * the brand page had picked comes along (`?map=`), and the drop tapped there (`?pin=`).
 */
export default function BrandMapScreen() {
  const insets = useSafeAreaInsets();
  const { id, map, pin } = useLocalSearchParams<{ id: string; map?: string; pin?: string }>();
  const { data: brand } = useBrandQuery(id ?? null);
  const brandMap = useBrandMap(brand?.id ?? null, map);
  // For the sheet's distance and "in range"; the camera follows the drops, not the fan.
  const geo = useGeolocation();
  const requireAuth = useSession((s) => s.requireAuth);
  // A drop tapped on the brand page's map opens here with its sheet up.
  const [selectedId, setSelectedId] = useState<string | null>(pin ?? null);
  const selected: ArPin | null = brandMap.pins.find((p) => p.id === selectedId) ?? null;

  const capture = useCallback(
    (pin: ArPin) => {
      const go = () => router.push({ pathname: "/ar", params: { target: pin.id } });
      setSelectedId(null);
      if (!requireAuth("collect", go)) return;
      go();
    },
    [requireAuth],
  );
  const directions = useCallback((pin: ArPin, mode: TravelMode) => {
    setSelectedId(null);
    router.push({ pathname: "/directions/[id]", params: { id: pin.id, mode } });
  }, []);

  return (
    <View className="flex-1 bg-ar-bg">
      {brandMap.loading ? (
        <Skeleton style={{ flex: 1, borderRadius: 0 }} />
      ) : (
        <BrandPinsMap
          brandMap={brandMap}
          fallback={WORLD_VIEW}
          interactive
          selectedId={selectedId}
          onSelect={setSelectedId}
          onPress={() => setSelectedId(null)}
          padding={{ top: insets.top + 80, right: 48, bottom: insets.bottom + (brandMap.maps.length > 0 ? 190 : 60), left: 48 }}
        />
      )}
      {!brandMap.loading && !brandMap.pinsLoading && brandMap.pins.length === 0 && <NoBrandDrops />}

      <View style={{ position: "absolute", left: 16, right: 16, top: insets.top + 10, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <BackButton fallback="/brands" />
        {brand && (
          <Glass style={{ flexShrink: 1, height: 36, borderRadius: 18, paddingLeft: 4, paddingRight: 12, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <BrandAvatar src={brand.avatarUrl} style={{ width: 28, height: 28, borderRadius: 14 }} />
            <Text numberOfLines={1} className="shrink text-[13px] font-semibold text-ar-text">
              {brand.name}
            </Text>
            <Text className="font-hud text-[11px] text-ar-faint">
              {brandMap.loading || brandMap.pinsLoading ? "…" : `${brandMap.pins.length} ${brandMap.pins.length === 1 ? "drop" : "drops"}`}
            </Text>
          </Glass>
        )}
      </View>

      {(brandMap.mapsLoading || brandMap.maps.length > 0) && (
        <View style={{ position: "absolute", left: 12, right: 12, bottom: insets.bottom + 12 }}>
          <Glass style={{ borderRadius: 20, paddingTop: 10, paddingBottom: 10 }}>
            <Text className="font-hud px-5 text-[9.5px] font-semibold uppercase tracking-[2.4px] text-ar-faint">Maps</Text>
            <BrandMapCards brandMap={brandMap} onPick={() => setSelectedId(null)} />
          </Glass>
        </View>
      )}

      <PinSheet pin={selected} fix={geo.fix} onClose={() => setSelectedId(null)} onCapture={capture} onDirections={directions} />
    </View>
  );
}
