import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { resolveFont } from "~/theme/fonts";
import { useColors } from "~/theme/theme";

import { useLoop } from "./ambient";
import { BRAND } from "./brand";

/**
 * ── Glowing logo and scatter text ──────────────────────────────────────────
 * Used by the "Update ready" screen.
 */

const HUD_BOLD = resolveFont("hud", 700);

/** Deterministic "random" in [-1, 1], so the layout is the same every time. */
const jitter = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};

/** The platform mark with a breathing glow and, when big, a light sweep. */
export function GlowLogo({ size, glow = true }: { size: number; glow?: boolean }) {
  const { c } = useColors();
  const reduced = useReducedMotion();
  const radius = Math.round(size * 0.28);
  const breath = useLoop(1300);
  const halo = useAnimatedStyle(() => ({ shadowOpacity: 0.35 + 0.55 * breath.value }));
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduced || size < 64) return;
    sweep.value = withDelay(
      500,
      withRepeat(
        withSequence(withTiming(1, { duration: 1400 }), withDelay(2600, withTiming(0, { duration: 0 }))),
        -1,
      ),
    );
  }, [reduced, size, sweep]);
  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -size + sweep.value * size * 2.2 }, { skewX: "-12deg" }],
  }));
  return (
    <View style={{ width: size, height: size }}>
      {glow && !reduced && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: radius,
              backgroundColor: c("ar-green"),
              shadowColor: c("ar-green"),
              shadowRadius: size * 0.35,
              shadowOffset: { width: 0, height: 0 },
            },
            halo,
          ]}
        />
      )}
      <Image
        source={BRAND.mark}
        contentFit="cover"
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          borderWidth: 1,
          borderColor: c("ar-line"),
        }}
      />
      {glow && !reduced && size >= 64 && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: "hidden" }]}
        >
          <Animated.View style={[{ width: size / 2, height: size }, sweepStyle]}>
            <LinearGradient
              colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.28)", "rgba(255,255,255,0)"]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
      )}
    </View>
  );
}

function Letter({
  ch,
  i,
  delay,
  style,
}: {
  ch: string;
  i: number;
  delay: number;
  style: StyleProp<TextStyle>;
}) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withDelay(
      delay + i * 50,
      reduced ? withTiming(1, { duration: 250 }) : withSpring(1, { damping: 14, stiffness: 120 }),
    );
  }, [delay, i, p, reduced]);
  // Worked out up front: animated styles run on the UI thread.
  const dx = jitter(i, 1) * 140;
  const dy = jitter(i, 2) * 90;
  const turn = jitter(i, 3) * 90;
  const a = useAnimatedStyle(() => {
    const k = 1 - p.value;
    return reduced
      ? { opacity: p.value }
      : {
          opacity: Math.min(1, p.value * 1.6),
          transform: [
            { translateX: dx * k },
            { translateY: dy * k },
            { rotate: `${turn * k}deg` },
            { scale: 0.4 + 0.6 * p.value },
          ],
        };
  });
  return (
    <Animated.Text style={[style, a]}>{ch === " " ? "\u00A0" : ch}</Animated.Text>
  );
}

/** Letters fly in from scattered spots and settle into the word. */
export function ScatterText({
  text,
  delay = 0,
  size,
}: {
  text: string;
  delay?: number;
  size: number;
}) {
  const { c } = useColors();
  const style: TextStyle = {
    fontFamily: HUD_BOLD,
    fontSize: size,
    lineHeight: size * 1.1,
    letterSpacing: size * 0.12,
    color: c("ar-text"),
    textShadowColor: c("ar-green", 0.45),
    textShadowRadius: 18,
  };
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={text}
      style={{ flexDirection: "row", justifyContent: "center" }}
    >
      {[...text].map((ch, i) => (
        <Letter key={i} ch={ch} i={i} delay={delay} style={style} />
      ))}
    </View>
  );
}

/** The opening: the logo glows in, the name scatters into place, the line fades up. */
