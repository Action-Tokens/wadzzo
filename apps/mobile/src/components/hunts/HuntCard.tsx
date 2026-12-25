import { router } from "expo-router";
import { Check, Gift, MapPin, Users } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Skeleton } from "~/components/ui/Skeleton";
import { Bevel } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { distanceMeters, formatDistance } from "~/lib/ar/geo";
import type { GeoFix } from "~/lib/ar/types";
import type { FanHunt } from "~/lib/hunts/types";
import { useDistanceUnits } from "~/lib/units";
import { useColors } from "~/theme/theme";

import { PaperMap } from "./PaperMap";
import { PuzzleBoard } from "./PuzzleBoard";

/** Port of the web's HuntCard: its paper map, what it takes, how far the start is and your puzzle so far. */
export function HuntCard({ hunt: h, fix }: { hunt: FanHunt; fix?: GeoFix | null }) {
  useDistanceUnits();
  const { c } = useColors();
  const { done, total, complete } = h.progress;
  const start = h.map?.start ?? h.spots[0];
  const away = fix && start ? distanceMeters(fix, start) : null;

  return (
    <Pressable onPress={() => router.push(`/hunts/${h.id}`)} accessibilityRole="button" accessibilityLabel={`${h.title}, ${h.brand.name}`}>
      <Bevel style={{ borderRadius: 22, padding: 12, flexDirection: "row", gap: 12 }}>
        <View style={{ width: 92, borderRadius: 12, overflow: "hidden", alignSelf: "flex-start" }}>
          <PaperMap hunt={h} />
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row flex-wrap gap-1.5">
            {h.ended ? (
              <Badge>Ended</Badge>
            ) : complete ? (
              <Badge good icon={<Check size={10} strokeWidth={3} color={c("ar-green-hot")} />}>
                Finished
              </Badge>
            ) : (
              h.run && <Badge good>{`${done} of ${total} found`}</Badge>
            )}
            {!h.ended && h.reward && !h.reward.claimed && h.reward.remaining > 0 && (
              <Badge icon={<Gift size={10} color={c("ar-green-hot")} />}>Reward</Badge>
            )}
          </View>
          <Text numberOfLines={2} className="mt-1.5 text-[15px] font-semibold leading-5 text-ar-text">
            {h.title}
          </Text>
          <Text numberOfLines={1} className="text-[12px] text-ar-dim">
            {h.brand.name}
          </Text>
          <Text className="font-hud mt-1.5 text-[11px] font-semibold text-ar-dim" style={{ fontVariant: ["tabular-nums"] }}>
            {`${total} spots · ${formatDistance(h.distanceMetres)} · ~${h.estMinutes} min walk`}
          </Text>
          <View className="mt-2 flex-row items-end justify-between gap-3">
            <View className="gap-1">
              {away !== null && (
                <View className="flex-row items-center gap-1">
                  <MapPin size={11} color={c("ar-text-faint")} />
                  <Text className="font-hud text-[10.5px] font-semibold text-ar-faint">{`Starts ${formatDistance(away)} away`}</Text>
                </View>
              )}
              {h.runners > 0 && (
                <View className="flex-row items-center gap-1">
                  <Users size={11} color={c("ar-text-faint")} />
                  <Text className="font-hud text-[10.5px] font-semibold text-ar-faint">{`${h.runners} joined`}</Text>
                </View>
              )}
            </View>
            {h.run && (
              <View style={{ width: 74 }}>
                <PuzzleBoard cover={h.coverImage} found={h.spots.map((s) => s.done)} />
              </View>
            )}
          </View>
        </View>
      </Bevel>
    </Pressable>
  );
}

export function HuntCardSkeleton() {
  return (
    <Bevel style={{ borderRadius: 22, padding: 12, flexDirection: "row", gap: 12 }}>
      <Skeleton style={{ width: 92, height: 156, borderRadius: 12 }} />
      <View className="flex-1 gap-2 pt-6">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-2/3" />
      </View>
    </Bevel>
  );
}

function Badge({ children, icon, good = false }: { children: string; icon?: ReactNode; good?: boolean }) {
  const { c } = useColors();
  return (
    <View
      className="flex-row items-center gap-1 rounded-full border px-2 py-0.5"
      style={{ borderColor: good ? c("ar-green", 0.6) : c("ar-line"), backgroundColor: good ? c("ar-green", 0.15) : c("ar-surface", 0.8) }}
    >
      {icon}
      <Text
        className="font-hud text-[9.5px] font-bold uppercase tracking-[0.8px]"
        style={{ color: good ? c("ar-green-hot") : c("ar-text") }}
      >
        {children}
      </Text>
    </View>
  );
}
