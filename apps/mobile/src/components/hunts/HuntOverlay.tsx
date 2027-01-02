import { X } from "lucide-react-native";
import { memo, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import type { GeoFix } from "~/lib/ar/types";
import { nextSpot } from "~/lib/hunts/rules";
import type { FanHunt } from "~/lib/hunts/types";
import { useColors } from "~/theme/theme";

import { PuzzleBoard } from "./PuzzleBoard";

/**
 * Port of the web's HuntOverlay: the hunt being played, over the camera view (docs/hunts): the
 * puzzle filling up in order. The clue to the next spot is with the map (HuntMapPanel).
 * `fresh` is a piece just taken: it flies into its place. Tapping the puzzle opens it large.
 */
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
