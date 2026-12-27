import { LinearGradient } from "expo-linear-gradient";
import { Check, Lock, Zap } from "lucide-react-native";
import { memo } from "react";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";

import { Text } from "~/components/ui/Text";
import { pinStatus } from "~/lib/ar/rarity";
import { usePinImage } from "~/lib/ar/pinImage";
import type { ArPin } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

import { DEFAULT_PIN_PATH, PinGlyph } from "./PinGlyph";

/**
 * Port of the web's PinMarker: the brand's chosen shape (circle, star, their
 * own outline…) carrying its image or colour, with a rarity ring, stem and
 * ground shadow. The look comes resolved from the server (`pin.look`). Four states readable at a glance —
 * in range + claimable (full colour, raised), out of range (dimmed,
 * grounded), collected (desaturated, gold tick), locked/dead (flattened).
 *
 * Auto-collect pins can carry a ⚡ badge — the brand decides (`look.autoBadge`).
 *
 * GPU budget: up to 80 of these sit on the map at once, so only the selected
 * pin gets a blurred glow. Everything else is a crisp ring or flat fill —
 * each blurred boxShadow, and each group `opacity`, costs an offscreen pass
 * per frame (a device trace showed ~170/frame before this). Dimming is done
 * with colour alpha on the leaf layers instead of opacity on the group.
 */
export const PinMarker = memo(function PinMarker({ pin, selected, inRange, onSelect }: { pin: ArPin; selected: boolean; inRange: boolean; onSelect: (id: string) => void }) {
  const { c, rarity: rc } = useColors();
  const status = pinStatus(pin);
  const live = status === "collectible";
  const dead = status === "expired" || status === "depleted";
  const ring = dead ? c("ar-locked") : rc(pin.rarity);
  const ringA = (a: number) => (dead ? c("ar-locked", a) : rc(pin.rarity, a));
  const floating = live && inRange;

  const scale = useAnimatedStyle(() => ({ transform: [{ scale: withSpring(selected ? 1.22 : 1, { stiffness: 480, damping: 24 }) }] }));
  // Leaf-level dimming (see the GPU note above).
  const dim = dead ? 0.45 : live ? 1 : 0.75;
  const look = pin.look;
  const showBadge = look ? look.autoBadge : pin.autoCollect;
  const standsOnTip = look?.anchor === "bottom";
  // A small thumbnail, not the (often large) original: see lib/ar/pinImage.
  const image = usePinImage(look ? look.imageUrl : pin.brandImageUrl);

  return (
    <Pressable onPress={() => onSelect(pin.id)} accessibilityRole="button" accessibilityLabel={`${pin.title} — ${pin.brandName}`} hitSlop={6} style={{ width: 52, height: 58, alignItems: "center" }}>
      {/* Ground shadow: a flat soft-edged blob, no blur. */}
      <View
        style={{
          position: "absolute",
          bottom: 2,
          width: floating ? 22 : 28,
          height: 5,
          borderRadius: 3,
          backgroundColor: floating ? "rgba(0,0,0,0.3)" : "rgba(0,0,0,0.45)",
        }}
      />
      {/* In range: raised off its shadow. Nothing on a pin moves by itself, since dozens can be in reach. */}
      <View style={floating ? { transform: [{ translateY: -4 }] } : undefined}>
        <Animated.View
          style={[
            scale,
            {
              width: 42,
              height: 42,
              borderRadius: 21,
              alignItems: "center",
              justifyContent: "center",
              overflow: "visible",
              // The one blurred glow on the map: the pin you picked.
              boxShadow: selected ? `0 0 0 3px ${ringA(0.3)}, 0 0 26px -2px ${ringA(0.95)}` : undefined,
            },
          ]}
        >
          {/* Live pins: a crisp halo ring instead of a blurred glow. */}
          {live && !selected && (
            <View pointerEvents="none" style={{ position: "absolute", inset: -5, borderRadius: 26, borderWidth: 2, borderColor: ringA(0.3) }} />
          )}
          <PinGlyph
            path={look?.path ?? DEFAULT_PIN_PATH}
            size={42}
            fill={look?.color ?? c("ar-surface-3", dim)}
            under={c("ar-void")}
            imageUrl={image}
            imageFit={look?.imageFit}
            imageOpacity={status === "collected" ? 0.45 : dim}
            ringColor={ringA(dim)}
            placeholder={
              look && !look.imageUrl ? undefined : (
                <Text className="font-hud text-[15px] font-bold" style={{ color: ringA(dim) }}>
                  {pin.brandName.charAt(0)}
                </Text>
              )
            }
          />
          {status === "collected" && <CornerFlag bg={c("rarity-legendary")} fg="hsl(30, 90%, 10%)" Icon={Check} />}
          {status === "locked" && <CornerFlag bg={c("ar-surface-3")} fg={c("ar-text-faint")} Icon={Lock} border={c("ar-line-bright")} />}
          {live && showBadge && <CornerFlag bg={c("ar-green")} fg={c("ar-green-ink")} Icon={Zap} />}
        </Animated.View>
        {/* Stem — a teardrop stands on its own tip. */}
        {!standsOnTip && <LinearGradient colors={[ring, ringA(0)]} style={{ position: "absolute", bottom: -5, left: 20, width: 2, height: 9, borderRadius: 1, opacity: dead ? 0.3 : 0.85 }} />}
      </View>
    </Pressable>
  );
});

function CornerFlag({ bg, fg, Icon, border }: { bg: string; fg: string; Icon: typeof Check; border?: string }) {
  return (
    <View
      style={{
        position: "absolute",
        right: -5,
        top: -5,
        width: 17,
        height: 17,
        borderRadius: 9,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: bg,
        // A dark edge reads like the old drop shadow without a blur pass.
        borderWidth: 1,
        borderColor: border ?? "rgba(0,0,0,0.55)",
      }}
    >
      <Icon size={10} strokeWidth={3.4} color={fg} />
    </View>
  );
}
