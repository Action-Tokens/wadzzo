import { router } from "expo-router";
import { Map as MapIcon, Navigation, X } from "lucide-react-native";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { useArPose } from "~/components/ar/LiveHud";
import { Text } from "~/components/ui/Text";
import { distanceMeters, formatDistance } from "~/lib/ar/geo";
import type { GeoFix } from "~/lib/ar/types";
import { useFollowHunt } from "~/lib/hunts/api";
import { PAPER_HEIGHT, PAPER_WIDTH, paperLayout } from "~/lib/hunts/paper";
import { nextSpot } from "~/lib/hunts/rules";
import type { FanHunt } from "~/lib/hunts/types";
import { useDistanceUnits } from "~/lib/units";
import { type Calibration, yawFromForward } from "~/lib/viro/placement";
import { useColors } from "~/theme/theme";

import { PaperMap } from "./PaperMap";

const AMBER = "#ffb629";
const INK = "#3a2208";
const SHADOW = { textShadowColor: "rgba(0,0,0,0.85)", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } } as const;
const SETTLE = { damping: 40, stiffness: 420 } as const;
/** How much of the screen the open map takes. */
export const PANEL_SHARE = { half: 0.42, full: 0.7 } as const;
/** After the fan moves the map by hand, it is left alone this long. */
const HANDS_OFF_MS = 10_000;

/**
 * Opens the hunt's map, in reach of the thumb (the web's HuntButton). It says how far the next spot
 * is. With hunts around but none joined (`hunt` null) it opens the list of hunts instead.
 */
export const HuntButton = memo(function HuntButton({ hunt: h, count, fix, bottom, onOpen }: { hunt: FanHunt | null; count: number; fix: GeoFix | null; bottom: number; onOpen: () => void }) {
  useDistanceUnits();
  const next = h ? nextSpot(h, fix) : null;
  const away = fix && next ? formatDistance(distanceMeters(fix, next)) : null;
  const badge = h ? count > 1 : count > 0;
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut} style={{ position: "absolute", right: 12, bottom, width: 76, zIndex: 40 }}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={h ? `Open the hunt map${count > 1 ? `, ${count} hunts here` : ""}${away ? `. Next spot ${away} away` : ""}` : `Hunts near you: ${count}`}
        style={({ pressed }) => ({ alignItems: "center", gap: 5, transform: [{ scale: pressed ? 0.93 : 1 }] })}
      >
        <View style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: "#fff", backgroundColor: AMBER, alignItems: "center", justifyContent: "center" }}>
          <MapIcon size={25} strokeWidth={2.2} color={INK} />
          {badge && (
            <View style={{ position: "absolute", top: -7, right: -7, minWidth: 24, height: 24, borderRadius: 12, backgroundColor: INK, alignItems: "center", justifyContent: "center" }}>
              <Text className="text-[12px] font-bold text-white">{count}</Text>
            </View>
          )}
        </View>
        <View style={{ alignItems: "center" }}>
          <Text className="text-[12px] font-bold text-white" style={SHADOW}>{h ? "Hunt map" : "Hunts"}</Text>
          {away && <Text className="text-[12px] font-semibold text-white" style={{ ...SHADOW, fontVariant: ["tabular-nums"] }}>{away}</Text>}
        </View>
      </Pressable>
    </Animated.View>
  );
});

/**
 * The hunt being played, over the lower part of the camera view (the web's HuntPanel): the clue to
 * the next spot and the hunt's own treasure map with the fan on it. Dragged up it is larger, dragged
 * down, or with the cross, it goes away.
 */
export function HuntMapPanel({ hunt: h, others, fix, cal, onClose }: { hunt: FanHunt; others: FanHunt[]; fix: GeoFix | null; cal: Calibration | null; onClose: () => void }) {
  useDistanceUnits();
  const { c } = useColors();
  const insets = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const sizes = useMemo(() => ({ half: Math.round(screen * PANEL_SHARE.half), full: Math.round(screen * PANEL_SHARE.full) }), [screen]);
  const map = Boolean(h.mapImage);
  const [full, setFull] = useState(false);
  const height = useSharedValue(sizes.half);
  const rest = full ? sizes.full : sizes.half;
  useEffect(() => {
    height.set(withSpring(rest, SETTLE));
  }, [height, rest]);
  const tall = useAnimatedStyle(() => ({ height: height.get() }));

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => height.set(Math.min(sizes.full + 24, Math.max(0, rest - g.dy))),
        onPanResponderRelease: (_, g) => {
          // Where the flick was taking it.
          const to = rest - g.dy - g.vy * 180;
          if (to < sizes.half * 0.6) return onClose();
          const large = to > (sizes.half + sizes.full) / 2;
          setFull(large);
          height.set(withSpring(large ? sizes.full : sizes.half, SETTLE));
        },
        onPanResponderTerminate: () => height.set(withSpring(rest, SETTLE)),
      }),
    [height, rest, sizes, onClose],
  );

  const next = nextSpot(h, fix);
  const nextPin = next?.pinId && !next.unavailable ? next.pinId : null;
  return (
    <Animated.View
      entering={SlideInDown.duration(240)}
      exiting={SlideOutDown.duration(200)}
      accessibilityViewIsModal={false}
      style={[{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 45, overflow: "hidden", borderTopLeftRadius: 22, borderTopRightRadius: 22, backgroundColor: c("ar-surface") }, map ? tall : { paddingBottom: insets.bottom }]}
    >
      <View {...(map ? pan.panHandlers : {})} style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
        {map ? (
          <Pressable onPress={() => setFull((v) => !v)} accessibilityRole="button" accessibilityLabel={full ? "Make the map small" : "Make the map larger"} hitSlop={6} style={{ alignSelf: "center", height: 24, width: 96, alignItems: "center", justifyContent: "center" }}>
            <View style={{ width: 44, height: 6, borderRadius: 3, backgroundColor: c("ar-text-dim", 0.6) }} />
          </Pressable>
        ) : (
          <View style={{ height: 12 }} />
        )}
        {others.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, marginBottom: 8, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
            {others.map((o) => {
              const on = o.id === h.id;
              return (
                <Pressable
                  key={o.id}
                  onPress={() => useFollowHunt.getState().follow(o.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${o.title}, ${o.progress.done} of ${o.spots.length} found`}
                  style={{ height: 40, maxWidth: 250, borderRadius: 20, borderWidth: 1, borderColor: on ? AMBER : c("ar-text-dim", 0.35), backgroundColor: on ? AMBER : "transparent", paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Text numberOfLines={1} className="shrink text-[13px] font-semibold" style={{ color: on ? INK : c("ar-text") }}>{o.title}</Text>
                  <Text className="text-[13px] font-semibold" style={{ color: on ? INK : c("ar-text"), fontVariant: ["tabular-nums"] }}>{`${o.progress.done}/${o.spots.length}`}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        <View style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View className="min-w-0 flex-1" accessibilityLiveRegion="polite">
            {next ? (
              <>
                <Text className="text-[12px] font-semibold text-ar-green-hot" style={{ fontVariant: ["tabular-nums"] }}>
                  {`Spot ${next.position} of ${h.spots.length}${fix ? ` · ${formatDistance(distanceMeters(fix, next))} away` : ""}`}
                </Text>
                <Text numberOfLines={3} className="text-[14.5px] font-medium leading-[20px] text-ar-text">
                  {next.unavailable ? "This spot is no longer available." : next.clue}
                </Text>
              </>
            ) : (
              <Text className="text-[14.5px] font-medium text-ar-text">You found every piece.</Text>
            )}
          </View>
          {nextPin && (
            <Pressable
              onPress={() => router.push({ pathname: "/directions/[id]", params: { id: nextPin, mode: "walk" } })}
              accessibilityRole="button"
              accessibilityLabel={`Directions to spot ${next!.position}`}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c("ar-green") }}
            >
              <Navigation size={18} strokeWidth={2.4} color="#000" />
            </Pressable>
          )}
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the map" style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c("ar-text-dim", 0.35), alignItems: "center", justifyContent: "center" }}>
            <X size={19} strokeWidth={2.4} color={c("ar-text")} />
          </Pressable>
        </View>
      </View>
      {map && <MapView key={h.id} hunt={h} fix={fix} cal={cal} />}
    </Animated.View>
  );
}

/** The paper map as wide as the screen, moved up and down so the fan and the next spot are in view. */
function MapView({ hunt: h, fix, cal }: { hunt: FanHunt; fix: GeoFix | null; cal: Calibration | null }) {
  const { width } = useWindowDimensions();
  const paper = (width * PAPER_HEIGHT) / PAPER_WIDTH;
  const list = useRef<ScrollView>(null);
  const touched = useRef(0);
  const [box, setBox] = useState(0);
  const layout = useMemo(() => (h.map ? paperLayout({ ...h.map, spots: h.spots }) : null), [h.map, h.spots]);
  const next = nextSpot(h, fix);
  const spotY = next && layout ? layout.spots[next.position - 1]![1] : null;
  const you = fix && layout ? layout.place(fix) : null;
  const youY = you ? Math.min(1, Math.max(0, you[1])) : null;
  // The middle of what matters, in steps so it doesn't creep.
  const middle = spotY === null ? null : Math.round((youY === null ? spotY : (spotY + youY) / 2) * 25) / 25;
  useEffect(() => {
    if (middle === null || !box || Date.now() - touched.current < HANDS_OFF_MS) return;
    list.current?.scrollTo({ y: Math.min(Math.max(0, paper - box), Math.max(0, middle * paper - box / 2)), animated: true });
  }, [middle, box, paper]);
  return (
    <ScrollView
      ref={list}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      onLayout={(e) => setBox(e.nativeEvent.layout.height)}
      onScrollBeginDrag={() => {
        touched.current = Date.now();
      }}
    >
      <PaperMap hunt={h} />
      {fix && you && layout && <You at={you} reach={fix.accuracy * layout.perMetre * width} width={width} height={paper} cal={cal} />}
    </ScrollView>
  );
}

const BLUE = "#1668e3";
/** The fan on the paper: an arrow the way the camera looks, in the circle they may be in. */
function You({ at: [px, py], reach, width, height, cal }: { at: readonly [number, number]; reach: number; width: number; height: number; cal: Calibration | null }) {
  const yaw = useArPose((s) => (s.pose && cal ? Math.round(((yawFromForward(s.pose.forward) + cal.sceneNorthOffset) % 360) / 3) * 3 : null));
  const edge = 22;
  const [x, y] = [Math.min(width - edge, Math.max(edge, px * width)), Math.min(height - edge, Math.max(edge, py * height))];
  const outside = Math.abs(x - px * width) > 1 || Math.abs(y - py * height) > 1;
  const r = Math.min(reach, width / 2);
  return (
    <View pointerEvents="none" accessible accessibilityLabel="You are here" style={{ position: "absolute", left: x, top: y, opacity: outside ? 0.7 : 1 }}>
      {!outside && r > 22 && (
        <View style={{ position: "absolute", left: -r, top: -r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: "rgba(22,104,227,0.14)", borderWidth: 1, borderColor: "rgba(22,104,227,0.4)" }} />
      )}
      {yaw !== null && (
        <View style={{ position: "absolute", left: -34, top: -34, transform: [{ rotate: `${yaw}deg` }] }}>
          <Svg width={68} height={68} viewBox="-34 -34 68 68">
            <Path d="M0 -31L13 -5H-13Z" fill={BLUE} stroke="#fff" strokeWidth={2.5} strokeLinejoin="round" />
          </Svg>
        </View>
      )}
      <View style={{ position: "absolute", left: -11, top: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: BLUE, borderWidth: 3, borderColor: "#fff" }} />
    </View>
  );
}
