import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { Gamepad2, HandGrab, RotateCw } from "lucide-react-native";
import { memo, useEffect } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Spinner } from "~/components/ui/Spinner";
import { Text } from "~/components/ui/Text";
import { useFeedbackSettings } from "~/lib/ar/feedback";
import type { ArPin } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

/** The round button's size, and the ring round it. */
const SIZE = 76;
const RING = SIZE + 16;
/** The whole thing's width (the pin's name is cut to it). */
const WIDTH = 184;
const INK = "#04210d";
/** Bright in both themes: it is read over the camera, not over the app. */
const LABEL = "#8dff6a";
const SHADOW = { textShadowColor: "rgba(0,0,0,0.85)", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } } as const;

/** Pressed in: quick and firm. Let go: springs back past its size and settles. */
const PRESS_IN = { damping: 20, stiffness: 1100, mass: 0.5 } as const;
const RELEASE = { damping: 10, stiffness: 520, mass: 0.6 } as const;

/**
 * The AR screen's collect action: a round green "grab it" button with COLLECT and the pin's name
 * under it. A ring pulses out from it while it waits to be taken. A tap pushes it in with a firm
 * buzz and a burst, and it springs back. While the server records the collect (`busy`) it can't be
 * pressed again: a spinner, "Collecting…" and the ring glowing. All motion runs on the UI thread.
 * A pin with a game (docs/collect-games) names what the fan is about to do instead ("Launch a
 * net"); once that game is won but the collect failed, it says "Try again".
 * It's memoized: the AR screen re-renders 10 times a second as the camera moves.
 */
export const CollectButton = memo(function CollectButton({ pin, busy, retry, onCollect }: { pin: ArPin; busy?: boolean; retry?: boolean; onCollect?: (pin: ArPin) => void }) {
  const { c } = useColors();
  const action = retry ? "Try again" : (pin.game?.verb ?? "Collect");
  const Icon = retry ? RotateCw : pin.game ? Gamepad2 : HandGrab;
  const { haptics } = useFeedbackSettings();
  const press = useSharedValue(0);
  const pulse = useSharedValue(0);
  const burst = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(pulse);
    pulse.set(0);
    if (busy) {
      press.set(withSpring(0.5, RELEASE));
      pulse.set(withRepeat(withSequence(withTiming(1, { duration: 520, easing: Easing.out(Easing.quad) }), withTiming(0.3, { duration: 520 })), -1, false));
    } else {
      press.set(withSpring(0, RELEASE));
      pulse.set(withRepeat(withTiming(1, { duration: 1_600, easing: Easing.out(Easing.quad) }), -1, false));
    }
    return () => cancelAnimation(pulse);
  }, [busy, press, pulse]);

  const button = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.get() * 0.12 }] }));
  // Waiting: a ring that grows and fades, again and again. Busy: the ring stays and glows.
  const ring = useAnimatedStyle(() =>
    busy
      ? { opacity: 0.35 + pulse.get() * 0.6, transform: [{ scale: 1 }] }
      : { opacity: (1 - pulse.get()) * 0.8, transform: [{ scale: 0.86 + pulse.get() * 0.3 }] },
  );
  const pop = useAnimatedStyle(() => ({
    opacity: burst.get() > 0 ? (1 - burst.get()) * 0.9 : 0,
    transform: [{ scale: 1 + burst.get() * 0.6 }],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? `Collecting ${pin.title}` : `${action}: ${pin.title}`}
      accessibilityState={{ busy: !!busy, disabled: !!busy }}
      disabled={busy || !onCollect}
      hitSlop={12}
      onPressIn={() => {
        press.set(withSpring(1, PRESS_IN));
        if (haptics) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      }}
      onPressOut={() => {
        if (!busy) press.set(withSpring(0, RELEASE));
      }}
      onPress={() => {
        burst.set(0);
        burst.set(withTiming(1, { duration: 480, easing: Easing.out(Easing.cubic) }));
        // A tap, not a win yet: the success buzz comes once the server has recorded the collect.
        if (haptics) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
        onCollect?.(pin);
      }}
      style={{ alignSelf: "center", alignItems: "center", width: WIDTH }}
    >
      <View style={{ width: RING, height: RING, alignItems: "center", justifyContent: "center" }}>
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2.5, borderColor: c("ar-green-hot") }, ring]}
        />
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: c("ar-green", 0.5) }, pop]}
        />
        <Animated.View
          style={[
            { width: SIZE, height: SIZE, borderRadius: SIZE / 2, shadowColor: c("ar-green-hot"), shadowOpacity: 0.7, shadowRadius: 14, shadowOffset: { width: 0, height: 0 }, elevation: 10 },
            button,
          ]}
        >
          <LinearGradient
            colors={["#d2ffa8", "#45d85e", "#1fa443"]}
            start={{ x: 0.25, y: 0 }}
            end={{ x: 0.75, y: 1 }}
            style={{ flex: 1, borderRadius: SIZE / 2, borderWidth: 3, borderColor: "rgba(255,255,255,0.85)", alignItems: "center", justifyContent: "center" }}
          >
            {busy ? <Spinner size={28} color={INK} /> : <Icon size={32} strokeWidth={2.4} color={INK} />}
          </LinearGradient>
        </Animated.View>
      </View>
      <Text numberOfLines={1} className="font-hud mt-0.5 text-[13px] font-bold uppercase tracking-[1.8px]" style={[{ color: LABEL }, SHADOW]}>
        {busy ? "Collecting…" : action}
      </Text>
      <Text numberOfLines={1} className="text-[11px] font-semibold text-white" style={[{ maxWidth: WIDTH }, SHADOW]}>
        {pin.title}
      </Text>
    </Pressable>
  );
});
