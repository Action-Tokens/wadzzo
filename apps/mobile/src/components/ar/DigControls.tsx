import { useEffect, useRef } from "react";
import { type GestureResponderEvent, Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";

import { Spinner } from "~/components/ui/Spinner";
import { Text } from "~/components/ui/Text";
import { type DigHand, DIG_STROKES, HOLD_STROKE_MS, moveHand, shovelLift, startHand } from "~/lib/ar/dig";
import { thumb, useSite } from "~/lib/ar/digging";

const AMBER = "#ffb629";
const DARK = "rgba(11,19,14,0.85)";

/**
 * A thumb sliding up and down anywhere on the camera view digs; held still, it digs by itself.
 * `onStroke` says whether it dug: if not (signed out), the thumb has to come down again.
 */
export function DigPad({ onStroke }: { onStroke: () => boolean }) {
  const at = useRef<{ hand: DigHand; ground: number; x: number } | null>(null);
  const hold = useRef<ReturnType<typeof setInterval> | null>(null);
  const strokeRef = useRef(onStroke);
  useEffect(() => {
    strokeRef.current = onStroke;
  }, [onStroke]);
  const stopHold = () => {
    if (hold.current) clearInterval(hold.current);
    hold.current = null;
  };
  const letGo = () => {
    stopHold();
    at.current = null;
    thumb.hand = null;
  };
  const stroke = () => {
    if (!strokeRef.current()) letGo();
  };
  useEffect(
    () => () => {
      if (hold.current) clearInterval(hold.current);
      thumb.hand = null;
    },
    [],
  );
  return (
    <View
      style={[StyleSheet.absoluteFill, { zIndex: 20 }]}
      accessible={false}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e: GestureResponderEvent) => {
        const { pageX, pageY } = e.nativeEvent;
        at.current = { hand: startHand(pageY), ground: pageY, x: pageX };
        stopHold();
        hold.current = setInterval(stroke, HOLD_STROKE_MS);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const was = at.current;
        if (!was) return;
        const { pageX, pageY } = e.nativeEvent;
        const { ground, lift } = shovelLift(was.ground, pageY);
        const next = moveHand(was.hand, pageY);
        at.current = { hand: next.hand, ground, x: was.x };
        // Barely moved is held still: the shovel then moves by itself.
        if (thumb.hand || lift > 0.1) thumb.hand = { lift, lean: Math.max(-1, Math.min(1, (pageX - was.x) / 90)) };
        if (!next.stroke) return;
        stopHold();
        stroke();
      }}
      onResponderRelease={letGo}
      onResponderTerminate={letGo}
    />
  );
}

/** Under the shovel: what to do with it, and a dot for each stroke. A tap digs too (VoiceOver). */
export function DigControl({ title, strokes, busy, failed, onTap }: { title: string; strokes: number; busy: boolean; failed: boolean; onTap: () => void }) {
  const digging = strokes > 0 && strokes < DIG_STROKES;
  const words = failed ? "Try again" : busy || strokes >= DIG_STROKES ? "Out it comes…" : "Drag up and down to dig";
  return (
    <Pressable
      disabled={busy}
      onPress={onTap}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      accessibilityLabel={failed ? `Collect ${title} again` : busy ? `Collecting ${title}` : `Dig up ${title}: ${strokes} of ${DIG_STROKES} strokes`}
      style={{ alignSelf: "center", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 999, backgroundColor: DARK, minHeight: digging ? 28 : 54, paddingHorizontal: digging ? 16 : 18 }}
    >
      {!digging && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {busy && <Spinner size={15} color="#fff" />}
          <Text className="text-[14px] font-bold text-white">{words}</Text>
        </View>
      )}
      <View style={{ flexDirection: "row", gap: 6 }}>
        {Array.from({ length: DIG_STROKES }, (_, i) => (
          <View key={i} style={{ width: 24, height: 6, borderRadius: 3, backgroundColor: i < strokes ? AMBER : "rgba(255,255,255,0.25)" }} />
        ))}
      </View>
    </Pressable>
  );
}

/** A phone tipping forward over the ground. */
function TippingPhone() {
  const tip = useSharedValue(0);
  useEffect(() => {
    tip.set(withRepeat(withSequence(withTiming(58, { duration: 950 }), withTiming(58, { duration: 700 }), withTiming(0, { duration: 750 })), -1, false));
  }, [tip]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${tip.get()}deg` }] }));
  return (
    <View style={{ width: 28, height: 28, alignItems: "center" }}>
      <Animated.View style={[{ width: 7, height: 20, borderRadius: 2.5, backgroundColor: "#fff" }, style]} />
      <View style={{ position: "absolute", bottom: 1, width: 24, height: 2.5, borderRadius: 2, backgroundColor: AMBER }} />
    </View>
  );
}

/** What to do next to get to the shovel (the web's DigGuide). */
export function DigGuide() {
  const stage = useSite((s) => s.stage);
  const searching = useSite((s) => s.searching);
  if (stage === "dig") return null;
  const [title, note] =
    stage === "find"
      ? ["Treasure is close", "Turn to find the light"]
      : searching
        ? ["Finding the ground", "Move your phone slowly"]
        : ["Point at the ground", "Hold it there to dig"];
  return (
    <Animated.View key={title} entering={FadeInDown} exiting={FadeOutDown} pointerEvents="none" accessibilityLiveRegion="polite" style={{ alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, backgroundColor: DARK, paddingVertical: 6, paddingLeft: 8, paddingRight: 16 }}>
      {stage === "ground" ? (
        <TippingPhone />
      ) : (
        <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,182,41,0.35)" }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: AMBER }} />
        </View>
      )}
      <View>
        <Text className="text-[13px] font-bold text-white">{title}</Text>
        <Text className="text-[11px] text-white/80">{note}</Text>
      </View>
    </Animated.View>
  );
}
