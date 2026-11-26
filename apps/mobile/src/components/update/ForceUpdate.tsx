import { ArrowUpCircle, Sparkles, X } from "lucide-react-native";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  FadeInDown,
  SlideInDown,
  SlideOutDown,
  ZoomIn,
  useAnimatedStyle,
  useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarHeight } from "~/components/shell/BottomTabBar";
import { ArButton } from "~/components/ui/ArButton";
import { Text } from "~/components/ui/Text";
import { Ambient, useLoop } from "~/components/welcome/ambient";
import { GlowLogo, ScatterText } from "~/components/welcome/brandMotion";
import { useColors } from "~/theme/theme";

export interface UpdateInfo {
  /** The version the store has, e.g. "6.2.0". */
  latest: string;
  /** 2–3 short "what's new" lines, set on the server per release. */
  notes: string[];
  storeUrl: string;
}

/**
 * Shown when this build is older than the server's minimum in the A or B part
 * of A.B.C. It can't be skipped, but the login is kept: after updating, the
 * person opens the app still signed in.
 *
 * Same look as the welcome chat: the living background with the scattered
 * brand words, the glowing logo, and the title scattering into place.
 */
export function ForceUpdate({ info }: { info: UpdateInfo }) {
  const insets = useSafeAreaInsets();
  const { c } = useColors();
  const reduced = useReducedMotion();
  const enter = (delay: number) =>
    reduced ? undefined : FadeInDown.delay(delay).springify().stiffness(240).damping(26);

  return (
    <View
      style={[StyleSheet.absoluteFill, { zIndex: 100, backgroundColor: c("ar-bg") }]}
      accessibilityViewIsModal
    >
      <Ambient active bloom={false} />
      <View
        style={{
          flex: 1,
          justifyContent: "space-between",
          paddingHorizontal: 24,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Animated.View
            entering={reduced ? undefined : ZoomIn.springify().stiffness(140).damping(12)}
          >
            <GlowLogo size={104} />
          </Animated.View>

          <Animated.View entering={enter(200)} style={{ marginTop: 32 }}>
            <Text
              className="font-hud text-[11px] font-semibold uppercase text-ar-green"
              style={{ letterSpacing: 3.5, textAlign: "center" }}
            >
              {info.latest ? `Version ${info.latest}` : "New version"}
            </Text>
          </Animated.View>
          <View style={{ marginTop: 12 }}>
            <ScatterText text="UPDATE READY" delay={350} size={30} />
          </View>
          <Animated.View entering={enter(1100)}>
            <Text className="mt-3 max-w-[19rem] text-center text-[15px] leading-6 text-ar-dim">
              A new version is here. Update to keep collecting. You’ll stay signed in.
            </Text>
          </Animated.View>

          {info.notes.length > 0 && (
            <Animated.View
              entering={enter(1300)}
              style={{
                marginTop: 28,
                width: "100%",
                gap: 12,
                borderRadius: 22,
                paddingHorizontal: 20,
                paddingVertical: 16,
                borderWidth: 1,
                borderColor: c("ar-green", 0.35),
                backgroundColor: c("ar-surface-2"),
                shadowColor: c("ar-green"),
                shadowOpacity: 0.25,
                shadowRadius: 18,
                shadowOffset: { width: 0, height: 0 },
              }}
            >
              <Text
                className="font-hud text-[10px] font-semibold uppercase text-ar-green"
                style={{ letterSpacing: 2 }}
              >
                What’s new
              </Text>
              {info.notes.slice(0, 3).map((note) => (
                <View
                  key={note}
                  style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}
                >
                  <Sparkles
                    size={15}
                    strokeWidth={2.3}
                    color={c("ar-green")}
                    style={{ marginTop: 3 }}
                  />
                  <Text
                    className="text-[14px] leading-[21px] text-ar-text"
                    style={{ flexShrink: 1 }}
                  >
                    {note}
                  </Text>
                </View>
              ))}
            </Animated.View>
          )}
        </View>

        <Animated.View
          entering={enter(1500)}
          style={{
            borderRadius: 22,
            shadowColor: c("ar-green"),
            shadowOpacity: 0.45,
            shadowRadius: 20,
            shadowOffset: { width: 0, height: 0 },
          }}
        >
          <ArButton
            variant="primary"
            size="lg"
            block
            icon={ArrowUpCircle}
            onPress={() => void Linking.openURL(info.storeUrl)}
          >
            Update now
          </ArButton>
        </Animated.View>
      </View>
    </View>
  );
}

/**
 * For C (patch) releases: a quiet, dismissible toast that never blocks. It
 * sits just above the bottom nav (clearing the raised AR button, the same gap
 * the map uses), slides up with a soft green glow, and its icon pulses gently.
 */
export function UpdateBanner({ info, onDismiss }: { info: UpdateInfo; onDismiss: () => void }) {
  const { c } = useColors();
  const tabBarHeight = useTabBarHeight();
  const reduced = useReducedMotion();
  const pulse = useLoop(1200);
  // Opacity and scale only: cheap to animate, so the pulse stays smooth.
  const halo = useAnimatedStyle(() => ({
    opacity: 0.25 + 0.45 * pulse.value,
    transform: [{ scale: 1 + 0.35 * pulse.value }],
  }));
  return (
    <Animated.View
      entering={reduced ? undefined : SlideInDown.springify().stiffness(220).damping(24)}
      exiting={reduced ? undefined : SlideOutDown.duration(220)}
      style={{
        position: "absolute",
        left: 12,
        right: 12,
        bottom: tabBarHeight + 36,
        zIndex: 60,
        borderRadius: 22,
        shadowColor: c("ar-green"),
        shadowOpacity: 0.5,
        shadowRadius: 22,
        shadowOffset: { width: 0, height: 0 },
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 14,
          paddingVertical: 12,
          borderRadius: 22,
          borderWidth: 1,
          borderColor: c("ar-green", 0.55),
          backgroundColor: c("ar-surface"),
          overflow: "hidden",
        }}
      >
        {/* A faint green wash across the toast. */}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: c("ar-green", 0.08) }]}
        />
        <View style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
          {!reduced && (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { borderRadius: 18, backgroundColor: c("ar-green", 0.35) },
                halo,
              ]}
            />
          )}
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: c("ar-green", 0.18),
              borderWidth: 1,
              borderColor: c("ar-green", 0.5),
            }}
          >
            <ArrowUpCircle size={19} strokeWidth={2.2} color={c("ar-green")} />
          </View>
        </View>
        <Pressable
          onPress={() => void Linking.openURL(info.storeUrl)}
          style={{ flex: 1 }}
          accessibilityRole="link"
          accessibilityLabel={`Update available, version ${info.latest}. Tap to update.`}
        >
          <Text className="font-hud text-[14px] font-bold text-ar-text">Update available</Text>
          <Text className="text-[12px] text-ar-dim">Version {info.latest} · tap to update</Text>
        </Pressable>
        <Pressable
          onPress={onDismiss}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
        >
          <X size={18} color={c("ar-text-faint")} />
        </Pressable>
      </View>
    </Animated.View>
  );
}
