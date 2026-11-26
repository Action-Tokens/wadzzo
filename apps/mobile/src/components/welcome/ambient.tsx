import { useEffect } from "react";
import { Platform, Text as RNText, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, RadialGradient, Rect, Stop, Text as SvgText } from "react-native-svg";

import { Grid } from "~/components/ui/surfaces";
import { resolveFont } from "~/theme/fonts";
import { useColors } from "~/theme/theme";
import type { TokenName } from "~/theme/tokens";

import { BRAND } from "./brand";

/**
 * ── Background for the onboarding window (mobile) ──────────────────────────
 *
 * Same look as the web (`packages/welcome/src/ambient.tsx`): a living glow in
 * the platform greens with the brand words scattered over it. Holds still
 * with Reduce Motion on.
 */

const HUD_BOLD = resolveFont("hud", 700);
const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

/** A 0→1→0 loop, for things that drift and breathe. */
export function useLoop(duration: number, delay = 0) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    p.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true),
    );
  }, [delay, duration, p, reduced]);
  return p;
}

/* ── Light ───────────────────────────────────────────────────────────────── */

/** A soft round glow: a radial gradient that drifts, breathes and pulses. */
function Glow({
  id,
  token,
  left,
  top,
  width,
  height,
  opacity,
  drift,
  duration,
  delay,
}: {
  id: string;
  token: TokenName;
  /** Fractions of the screen. */
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: [number, number];
  /** Drift in fractions of the screen. */
  drift: [number, number];
  duration: number;
  delay?: number;
}) {
  const { c } = useColors();
  const { width: W, height: H } = useWindowDimensions();
  const p = useLoop(duration, delay);
  const style = useAnimatedStyle(() => ({
    opacity: opacity[0] + (opacity[1] - opacity[0]) * p.value,
    transform: [
      { translateX: drift[0] * W * p.value },
      { translateY: drift[1] * H * p.value },
      { scale: 1 + 0.12 * p.value },
    ],
  }));
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: left * W,
          top: top * H,
          width: width * W,
          height: height * H,
        },
        style,
      ]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={c(token)} stopOpacity={1} />
            <Stop offset="0.45" stopColor={c(token)} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c(token)} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * The living background, in the platform's own greens only: deep and bright
 * green glows trading places on slow offset loops, a wandering hot spark, the
 * grid, the scattered brand words, and a calm middle so messages read well.
 * Lighter on the light theme, where dark greens would turn grey.
 */
export function Ambient({ active, bloom }: { active: boolean; bloom: boolean }) {
  const { c, theme } = useColors();
  const { width: W, height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const level = useSharedValue(active ? 1 : 0.75);
  useEffect(() => {
    level.value = withTiming(active ? 1 : 0.75, { duration: 1200 });
  }, [active, level]);
  const lights = useAnimatedStyle(() => ({ opacity: level.value }));
  const dark = theme === "dark";

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: dark ? 1 : 0.7 }]}>
        <Animated.View style={[StyleSheet.absoluteFill, lights]}>
          <Glow
            id="g1"
            token="ar-green-deep"
            left={-0.2}
            top={-0.12}
            width={1.4}
            height={0.42}
            opacity={[0.95, 0.35]}
            drift={[0.08, 0.02]}
            duration={12000}
          />
          <Glow
            id="g2"
            token="ar-green"
            left={-0.05}
            top={-0.1}
            width={1.1}
            height={0.34}
            opacity={[0.1, 0.5]}
            drift={[-0.08, 0.02]}
            duration={12000}
          />
          <Glow
            id="g3"
            token="ar-green-deep"
            left={-0.45}
            top={0.62}
            width={1.1}
            height={0.45}
            opacity={[0.35, 0.85]}
            drift={[0.15, -0.05]}
            duration={17000}
            delay={2000}
          />
          <Glow
            id="g4"
            token="ar-green"
            left={0.35}
            top={0.7}
            width={1}
            height={0.38}
            opacity={[0.32, 0.06]}
            drift={[-0.15, -0.05]}
            duration={15000}
            delay={4000}
          />
          <Glow
            id="g5"
            token="ar-green-hot"
            left={0.15}
            top={0.38}
            width={0.55}
            height={0.22}
            opacity={[0.05, 0.2]}
            drift={[0.3, -0.12]}
            duration={10000}
          />
        </Animated.View>
      </Animated.View>
      <Grid opacity={dark ? 0.05 : 0.07} />
      <ScatterWords />
      {/* Calm the middle so the conversation reads well. */}
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="calm" cx="50%" cy="68%" rx="75%" ry="55%">
            <Stop offset="0" stopColor={c("ar-bg")} stopOpacity={0.55} />
            <Stop offset="0.7" stopColor={c("ar-bg")} stopOpacity={0.15} />
            <Stop offset="1" stopColor={c("ar-bg")} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#calm)" />
      </Svg>
      {bloom && !reduced && <Bloom />}
    </View>
  );
}

/** The finish: a glow blooming out from the middle. */
function Bloom() {
  const { c } = useColors();
  const { width: W, height: H } = useWindowDimensions();
  const s = Math.min(W, H) * 1.1;
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 1400, easing: Easing.out(Easing.cubic) });
  }, [p]);
  const style = useAnimatedStyle(() => ({
    opacity: p.value < 0.5 ? p.value * 2 : 1 - (p.value - 0.5) * 0.8,
    transform: [{ scale: 0.2 + p.value * 1 }],
  }));
  return (
    <Animated.View
      style={[
        { position: "absolute", left: (W - s) / 2, top: (H - s) / 2, width: s, height: s },
        style,
      ]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="bloom" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={c("ar-green")} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c("ar-green")} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#bloom)" />
      </Svg>
    </Animated.View>
  );
}

/* ── Scattered words ─────────────────────────────────────────────────────── */

/**
 * The brand words scattered over the background, after the Action Tokens
 * loader and the same as the web: the name huge and faint, then the app's own
 * words in four looks (o = outline, n = neon, f = faint solid, m = small
 * mono), each with its own size and tilt. Still.
 *
 * [text, left %, top %, size (% of screen width), turn (deg), look]
 */
type Look = "o" | "n" | "f" | "m";
const NAME = BRAND.name.toUpperCase();
const SCATTER: [string, number, number, number, number, Look][] = [
  [NAME, -6, 5, 30, -8, "f"],
  [NAME, 26, 44, 26, -8, "o"],
  ["Drops", 60, 3, 12, 6, "o"],
  ["AR", 80, 20, 16, -4, "n"],
  ["Explore", 30, 17, 7, 4, "f"],
  [BRAND.tagline, 6, 31, 0, 0, "m"],
  [BRAND.hashtag, 54, 35, 7, -3, "n"],
  ["Collect", 2, 60, 11, 5, "n"],
  ["IRL", 82, 58, 9, -6, "f"],
  ["Pins", 68, 71, 11, 8, "o"],
  ["Claim it.", 4, 80, 8, -6, "f"],
  ["Live in AR", 58, 90, 0, 0, "m"],
  ["Own it.", 34, 93, 7, 3, "o"],
];

function ScatterWords() {
  const { c, theme } = useColors();
  // Dark ink on a pale page reads much stronger, so the light theme is softer.
  const k = theme === "dark" ? 1 : 0.55;
  const { width: W, height: H } = useWindowDimensions();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {SCATTER.map(([raw, left, top, size, turn, look], i) => {
        const text = raw.toUpperCase();
        const x = (left / 100) * W;
        const y = (top / 100) * H;
        const rotate = `${turn}deg`;
        if (look === "m")
          return (
            <RNText
              key={i}
              style={{
                position: "absolute",
                left: x,
                top: y,
                fontFamily: MONO,
                fontSize: 10,
                letterSpacing: 3.2,
                color: c("ar-text", 0.28 * k),
              }}
            >
              {text}
            </RNText>
          );
        const fontSize = Math.max(size * 2, Math.min((size / 100) * W, size * 9));
        if (look === "o") {
          // React Native text can't be outlined; SVG text can.
          const w = fontSize * text.length * 0.78;
          const h = fontSize * 1.1;
          return (
            <Svg
              key={i}
              width={w}
              height={h}
              style={{ position: "absolute", left: x, top: y, transform: [{ rotate }] }}
            >
              <SvgText
                x={0}
                y={fontSize * 0.86}
                fontFamily={HUD_BOLD}
                fontSize={fontSize}
                fill="none"
                stroke={c("ar-text", 0.16 * k)}
                strokeWidth={1}
              >
                {text}
              </SvgText>
            </Svg>
          );
        }
        const neon = look === "n";
        return (
          <RNText
            key={i}
            numberOfLines={1}
            style={{
              position: "absolute",
              left: x,
              top: y,
              fontFamily: HUD_BOLD,
              fontSize,
              lineHeight: fontSize * 0.95,
              color: neon ? c("ar-green", 0.2 * k) : c("ar-text", 0.05 * k),
              textShadowColor: neon ? c("ar-green", 0.35 * k) : undefined,
              textShadowRadius: neon ? 14 : 0,
              transform: [{ rotate }],
            }}
          >
            {text}
          </RNText>
        );
      })}
    </View>
  );
}
