import { Image } from "expo-image";
import { useEffect, useMemo, useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Circle, G, Path, Polyline } from "react-native-svg";

import { PAPER_HEIGHT, PAPER_WIDTH, paperLayout, type PaperPoint } from "~/lib/hunts/paper";
import { nextSpot } from "~/lib/hunts/rules";
import type { FanHunt } from "~/lib/hunts/types";

/**
 * Port of the web's PaperMap: the hunt's paper map (docs/hunts), the brand's saved picture with the
 * fan's own progress drawn on top: the way walked in green, a tick on each spot found and a ring
 * on the next one.
 */
export function PaperMap({ hunt: h, style }: { hunt: FanHunt; style?: StyleProp<ViewStyle> }) {
  const layout = useMemo(() => (h.map ? paperLayout({ ...h.map, spots: h.spots }) : null), [h.map, h.spots]);
  const [width, setWidth] = useState(0);
  if (!h.mapImage) return null;
  const next = h.run && !h.ended ? nextSpot(h) : null;
  const at = ([x, y]: PaperPoint): PaperPoint => [x * PAPER_WIDTH, y * PAPER_HEIGHT];
  const ring = next && layout ? at(layout.spots[next.position - 1]!) : null;

  return (
    <View
      style={[{ width: "100%", aspectRatio: PAPER_WIDTH / PAPER_HEIGHT, overflow: "hidden" }, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`The treasure map of ${h.title}: ${h.spots.length} spots, ${h.progress.done} found`}
    >
      <Image source={{ uri: h.mapImage }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
      {layout && (
        <Svg width="100%" height="100%" viewBox={`0 0 ${PAPER_WIDTH} ${PAPER_HEIGHT}`} style={{ position: "absolute", inset: 0 }}>
          {h.spots.map(
            (s, i) =>
              s.done && (
                <Polyline
                  key={`way-${s.position}`}
                  points={layout.lines[i]!.map((p) => at(p).join(",")).join(" ")}
                  fill="none"
                  stroke="#1f8a3b"
                  strokeWidth={11}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ),
          )}
          {h.spots.map((s, i) => {
            if (!s.done) return null;
            const [x, y] = at(layout.spots[i]!);
            return (
              <G key={s.position} x={x} y={y}>
                <Circle r={33} fill="#1f8a3b" stroke="#fff8e0" strokeWidth={6} />
                <Path d="M-14 1L-4 12L15 -11" fill="none" stroke="#fff" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
              </G>
            );
          })}
        </Svg>
      )}
      {ring && width > 0 && <PulseRing x={ring[0]} y={ring[1]} scale={width / PAPER_WIDTH} />}
    </View>
  );
}

/**
 * The ring on the next spot, breathing 44 → 56 → 44 every 2.4 s (as on the web). A plain view
 * scaled in a style: animating an SVG circle's radius threw on the UI thread (Reanimated) and
 * could freeze the screens above it.
 */
function PulseRing({ x, y, scale }: { x: number; y: number; scale: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 1_200, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [t]);
  const breathe = useAnimatedStyle(() => ({ transform: [{ scale: (44 + 12 * t.value) / 50 }] }));
  const d = 100 * scale;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: "absolute", left: x * scale - d / 2, top: y * scale - d / 2, width: d, height: d, borderRadius: d / 2, borderWidth: 9 * scale, borderColor: "#e0761a" },
        breathe,
      ]}
    />
  );
}
