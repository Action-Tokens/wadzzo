import { router } from "expo-router";
import { Navigation, X } from "lucide-react-native";
import { memo, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeInUp } from "react-native-reanimated";

import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { distanceMeters, formatDistance } from "~/lib/ar/geo";
import type { GeoFix } from "~/lib/ar/types";
import { nextSpot } from "~/lib/hunts/rules";
import type { FanHunt } from "~/lib/hunts/types";
import { useDistanceUnits } from "~/lib/units";
import { useColors } from "~/theme/theme";

import { PuzzleBoard } from "./PuzzleBoard";

/**
 * Port of the web's HuntOverlay: the hunt being played, over the camera view (docs/hunts). The
 * clue to the next spot at the top, and at the bottom right the puzzle filling up in order.
 * `fresh` is a piece just taken: it flies into its place. Tapping the puzzle opens it large.
 */
/**
 * The clue to the next spot ("Spot 2 of 3 · 40 m away" and its hint). The AR screen puts it just
 * above the collect button, in the same column, so the two never overlap. Memoized: the AR screen
 * re-renders often; the clue only changes with the hunt and your location.
 */
export const HuntClue = memo(function HuntClue({ hunt: h, fix, fresh }: { hunt: FanHunt; fix: GeoFix | null; fresh: number | null }) {
  useDistanceUnits();
  const { c } = useColors();
  const next = nextSpot(h, fix);
  if (!next || fresh !== null) return null;
  const nextPin = next.pinId && !next.unavailable ? next.pinId : null;
  return (
    <Animated.View key={next.position} entering={FadeInUp} style={{ width: "100%", maxWidth: 368, alignSelf: "center", marginBottom: 10 }}>
      <Glass style={{ borderRadius: 16, paddingVertical: 8, paddingLeft: 14, paddingRight: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View className="min-w-0 flex-1" accessibilityLiveRegion="polite">
          <Text className="text-[11px] font-semibold text-ar-green-hot" style={{ fontVariant: ["tabular-nums"] }}>
            {`Spot ${next.position} of ${h.spots.length}${fix ? ` · ${formatDistance(distanceMeters(fix, next))} away` : ""}`}
          </Text>
          <Text numberOfLines={3} className="text-[13px] font-medium leading-[18px] text-ar-text">
            {next.unavailable ? "This spot is no longer available." : next.clue}
          </Text>
        </View>
        {nextPin && (
          <Pressable
            onPress={() => router.push({ pathname: "/directions/[id]", params: { id: nextPin, mode: "walk" } })}
            accessibilityRole="button"
            accessibilityLabel={`Directions to spot ${next.position}`}
            style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: c("ar-green") }}
          >
            <Navigation size={16} strokeWidth={2.4} color="#000" />
          </Pressable>
        )}
      </Glass>
    </Animated.View>
  );
});

/**
 * The puzzle filling up in order, small in the top-right corner (under the radar). Tapping it
 * opens it large. Memoized: the puzzle only changes with the hunt.
 */
export const HuntOverlay = memo(function HuntOverlay({ hunt: h, fix, fresh, top }: { hunt: FanHunt; fix: GeoFix | null; fresh: number | null; top: number }) {
  const { c } = useColors();
  const [big, setBig] = useState(false);
  const next = nextSpot(h, fix);
  // The piece just taken counts as found at once, even if the new progress is still loading.
  const found = h.spots.map((s, i) => s.done || i === fresh);
  const done = found.filter(Boolean).length;
  const current = next ? next.position - 1 : null;

  return (
    <>
      <Pressable
        onPress={() => setBig(true)}
        accessibilityRole="button"
        accessibilityLabel={`Your puzzle: ${done} of ${h.spots.length} pieces. Open it large.`}
        style={{ position: "absolute", right: 16, top, width: 96, zIndex: 40 }}
      >
        <PuzzleBoard cover={h.coverImage} found={found} current={current} fresh={fresh} />
        <Text
          className="mt-1 text-center text-[12px] font-semibold text-white"
          style={{ fontVariant: ["tabular-nums"], textShadowColor: "#000", textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}
        >
          {`${done} of ${h.spots.length}`}
        </Text>
      </Pressable>

      <Modal visible={big} transparent animationType="fade" onRequestClose={() => setBig(false)}>
        <Pressable onPress={() => setBig(false)} accessibilityLabel={`Your puzzle in ${h.title}. Tap to close.`} style={{ flex: 1 }}>
          <Animated.View
            entering={FadeIn}
            style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 20, backgroundColor: "rgba(0,0,0,0.85)" }}
          >
            <View style={{ width: "100%", maxWidth: 440 }}>
              <PuzzleBoard cover={h.coverImage} found={found} current={current} numbers />
            </View>
            <Text className="text-[14px] font-semibold text-white">{`${h.title}: ${done} of ${h.spots.length} pieces`}</Text>
            <Glass style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" }}>
              <X size={20} color={c("ar-text")} />
            </Glass>
          </Animated.View>
        </Pressable>
      </Modal>
    </>
  );
});
