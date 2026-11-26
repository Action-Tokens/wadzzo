import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { useColors } from "~/theme/theme";

const PARTICLES = 18;

/**
 * The short "you're in" burst: dots in the platform greens (and a touch of
 * legendary gold) fly out from the centre and fade. Nothing at all with
 * Reduce Motion on.
 */
export function Celebrate() {
  const reduced = useReducedMotion();
  if (reduced) return null;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      className="items-center justify-center"
    >
      {Array.from({ length: PARTICLES }, (_, i) => (
        <Particle key={i} index={i} />
      ))}
    </View>
  );
}

function Particle({ index }: { index: number }) {
  const { c, theme } = useColors();
  const t = useSharedValue(0);
  const angle = (index / PARTICLES) * Math.PI * 2 + (index % 3) * 0.2;
  const distance = 110 + (index % 4) * 28;
  const size = 6 + (index % 3) * 3;
  const color = index % 3 === 0 ? c("rarity-legendary") : theme === "dark" ? "#ffffff" : c("ar-green");

  useEffect(() => {
    t.value = withDelay(
      index * 12,
      withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }),
    );
  }, [index, t]);

  const style = useAnimatedStyle(() => ({
    opacity: 1 - t.value,
    transform: [
      { translateX: Math.cos(angle) * distance * t.value },
      { translateY: Math.sin(angle) * distance * t.value },
      { scale: 1 - t.value * 0.4 },
    ],
  }));

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}
