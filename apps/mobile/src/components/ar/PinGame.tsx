import * as Haptics from "expo-haptics";
import { X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Image, Pressable, StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { useArPose } from "~/components/ar/LiveHud";
import { Spinner } from "~/components/ui/Spinner";
import { Text } from "~/components/ui/Text";
import { SERVER_URL } from "~/lib/api/client";
import { useSettings } from "~/lib/ar/feedback";
import type { ArPin } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

const PLAY_URL = `${SERVER_URL}/play`;
/** No game on screen by then: the connection is too poor, so the fan gets the simple one. */
const START_WITHIN_MS = 12_000;
/** How long the simple game is held. */
const HOLD_MS = 1_600;
/** Behind words, so they can be read over any street. */
const SCRIM = "rgba(11,15,13,0.55)";

type Message = { type: "hello" | "started" | "win" | "close" } | { type: "buzz"; pattern: number | number[] };

/**
 * The game a fan plays to collect a pin (docs/collect-games), standing at one spot in the AR view.
 * The games are a page on wadzzoAR (`/play`), clear so the AR camera shows behind it and told every
 * move of the phone. New ones reach the app without a release. If that page
 * can't be opened, a simple "hold the pin" game built into the app takes its place. After the win
 * it stays up, showing the pin, until the parent takes it away once the server has answered.
 *
 * Keep it mounted with no pin while the fan looks around: the page then loads out of sight, and a
 * game opens at once.
 */
export function PinGame({ pin, onWin, onClose }: { pin: ArPin | null; onWin: () => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const web = useRef<WebView>(null);
  /** The page itself: it stays loaded between games. */
  const [page, setPage] = useState<"loading" | "ready" | "failed">("loading");
  /** Counts up to load the page again after it failed. */
  const [attempt, setAttempt] = useState(0);
  /** The pin's own game: waiting for the page, on screen, or the simple one instead. */
  const [state, setState] = useState<"loading" | "playing" | "simple">("loading");
  const [won, setWon] = useState(false);
  const wonRef = useRef(false);

  // Another pin, or none: start clean.
  const [shown, setShown] = useState(pin?.id ?? null);
  if ((pin?.id ?? null) !== shown) {
    setShown(pin?.id ?? null);
    setState("loading");
    setWon(false);
    // It failed out of sight: worth another go now that it's needed.
    if (pin && page === "failed") {
      setPage("loading");
      setAttempt((n) => n + 1);
    }
  }

  const win = useCallback(() => {
    if (wonRef.current) return;
    wonRef.current = true;
    setWon(true);
    onWin();
  }, [onWin]);

  /** The page can't be used. Once the pin is won there is nothing left to play. */
  const pageFailed = useCallback(() => {
    setPage("failed");
    if (!wonRef.current) setState("simple");
  }, []);

  useEffect(() => {
    if (!pin || state !== "loading") return;
    const id = setTimeout(pageFailed, START_WITHIN_MS);
    return () => clearTimeout(id);
  }, [pin, state, pageFailed]);

  // Page and pin are both there: play. Without a pin the game is taken away, the page stays.
  const pinRef = useRef(pin);
  useEffect(() => {
    pinRef.current = pin;
  }, [pin]);
  const id = pin?.id;
  const { top, bottom } = insets;
  useEffect(() => {
    wonRef.current = false;
    const p = pinRef.current;
    if (page !== "ready" || !id || !p) return;
    const { sound, haptics } = useSettings.getState();
    const config = { game: p.game?.id ?? "", title: p.title, rarity: p.rarity, imageUrl: p.imageUrl, sound, haptics, top, bottom };
    const view = web.current;
    view?.injectJavaScript(`window.wadzzoPlay && window.wadzzoPlay(${JSON.stringify(config)}); true;`);
    return () => view?.injectJavaScript("window.wadzzoStop && window.wadzzoStop(); true;");
  }, [page, id, top, bottom]);

  // Where the phone is, so the game stays where it was put while the fan moves.
  useEffect(() => {
    if (state !== "playing") return;
    let sent = "";
    return useArPose.subscribe(({ pose }) => {
      if (!pose?.up) return;
      const script = viewScript(pose.position, pose.forward, pose.up);
      // A phone held still has nothing new to tell.
      if (script !== sent) web.current?.injectJavaScript(script);
      sent = script;
    });
  }, [state]);

  // Android's back button closes the game, not the AR screen (and nothing while the pin is saved).
  useEffect(() => {
    if (!id) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!wonRef.current) onClose();
      return true;
    });
    return () => sub.remove();
  }, [id, onClose]);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: Message;
    try {
      msg = JSON.parse(e.nativeEvent.data) as Message;
    } catch {
      return;
    }
    if (msg.type === "hello") setPage("ready");
    else if (msg.type === "started") setState((s) => (s === "loading" ? "playing" : s));
    else if (msg.type === "buzz") buzz(msg.pattern);
    else if (msg.type === "win") {
      if (pinRef.current) win();
    }
    else if (msg.type === "close" && !wonRef.current) onClose();
  };

  return (
    <View
      style={[StyleSheet.absoluteFill, { zIndex: 60 }]}
      pointerEvents={pin ? "auto" : "none"}
      accessibilityViewIsModal={Boolean(pin)}
      accessibilityElementsHidden={!pin}
      importantForAccessibility={pin ? "auto" : "no-hide-descendants"}
    >
      {pin && state === "simple" && <HoldGame pin={pin} won={won} onWin={win} />}
      {page !== "failed" && (
        <WebView
          key={attempt}
          ref={web}
          source={{ uri: PLAY_URL }}
          onMessage={onMessage}
          onError={pageFailed}
          onHttpError={(e) => {
            if (e.nativeEvent.url.startsWith(PLAY_URL)) pageFailed();
          }}
          // The phone ran short of memory and ended the page.
          onContentProcessDidTerminate={pageFailed}
          onRenderProcessGone={pageFailed}
          originWhitelist={["https://*", "http://*"]}
          onShouldStartLoadWithRequest={(r) => r.url.startsWith(PLAY_URL)}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          mediaPlaybackRequiresUserAction={false}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          textZoom={100}
          // Clear, so the AR camera shows through, and out of sight until the game is on.
          style={{ flex: 1, backgroundColor: "transparent", opacity: state === "playing" ? 1 : 0 }}
        />
      )}
      {pin && state === "loading" && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", gap: 14, backgroundColor: SCRIM }]}>
          <Spinner size={30} />
          <Text className="font-hud text-[12px] font-semibold uppercase tracking-[1.3px] text-white">Opening the game…</Text>
        </View>
      )}
      {/* The game has its own Close; this one is for when it isn't there. */}
      {pin && state !== "playing" && !won && (
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close the game"
          hitSlop={8}
          // The same round button, in the same place, as the games' own.
          style={{ position: "absolute", top: insets.top + 21, right: 21, width: 46, height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: "#c9a25a", backgroundColor: "#0f3a30", alignItems: "center", justifyContent: "center" }}
        >
          <X size={22} strokeWidth={2.2} color="#ffe2a0" />
        </Pressable>
      )}
    </View>
  );
}

/** Tells the page where the phone is (rounded: this runs on every camera frame). */
const viewScript = (...parts: number[][]) =>
  `window.wadzzoView&&window.wadzzoView(${parts.map((v) => `[${v.map((n) => n.toFixed(4)).join()}]`).join()});true;`;

/** The pages' vibration patterns, as this phone does them: iPhones have taps, not lengths. */
function buzz(pattern: number | number[]) {
  const total = Array.isArray(pattern) ? pattern.reduce((a, b) => a + b, 0) : pattern;
  if (Array.isArray(pattern) && pattern.length > 2) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  else if (total >= 25) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  else void Haptics.selectionAsync();
}

/** Hold the pin until it has filled up. Let go early and it empties again. */
function HoldGame({ pin, won, onWin }: { pin: ArPin; won: boolean; onWin: () => void }) {
  const { c } = useColors();
  const haptics = useSettings((s) => s.haptics);
  const fill = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const finish = () => {
    stop();
    fill.set(1);
    if (haptics) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onWin();
  };
  const press = () => {
    if (won) return;
    stop();
    cancelAnimation(fill);
    fill.set(0);
    fill.set(withTiming(1, { duration: HOLD_MS, easing: Easing.linear }));
    if (haptics) void Haptics.selectionAsync();
    timer.current = setTimeout(finish, HOLD_MS);
  };
  const letGo = () => {
    if (!timer.current) return;
    stop();
    fill.set(withTiming(0, { duration: 250 }));
  };

  const ring = useAnimatedStyle(() => ({ transform: [{ scale: 1 + fill.get() * 0.14 }], opacity: 0.35 + fill.get() * 0.65 }));
  const bar = useAnimatedStyle(() => ({ width: `${fill.get() * 100}%` }));

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: SCRIM }}>
      <Text className="font-hud text-center text-[20px] font-bold text-white">Hold to catch</Text>
      <Text className="mt-1 text-center text-[13px]" style={{ color: "rgba(255,255,255,0.7)" }} numberOfLines={2}>
        {pin.title}
      </Text>
      <Pressable
        onPressIn={press}
        onPressOut={letGo}
        disabled={won}
        // A finger that wanders a little while holding still counts.
        pressRetentionOffset={60}
        accessibilityRole="button"
        accessibilityLabel={`Catch ${pin.title}`}
        // Holding can't be done with a screen reader on: its own "activate" is enough.
        accessibilityActions={[{ name: "activate" }]}
        onAccessibilityAction={() => {
          if (!won) finish();
        }}
        style={{ marginVertical: 40, width: 230, height: 230, alignItems: "center", justifyContent: "center" }}
      >
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 115, borderWidth: 6, borderColor: c("ar-green-hot") }, ring]} />
        <Image source={{ uri: pin.imageUrl }} style={{ width: 200, height: 200, borderRadius: 100, backgroundColor: "#1c2420" }} />
      </Pressable>
      <View style={{ width: 230, height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.16)" }}>
        <Animated.View style={[{ height: 8, borderRadius: 4, backgroundColor: c("ar-green-hot") }, bar]} />
      </View>
      <Text className="mt-5 text-center text-[13.5px] text-white" accessibilityLiveRegion="polite">
        {won ? "Collecting your pin…" : "Press the pin and keep holding until the bar is full."}
      </Text>
    </View>
  );
}
