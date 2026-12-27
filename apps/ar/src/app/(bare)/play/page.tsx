"use client";

import { type ArView, type PlayHandle, playPinGame } from "@wadzzo/pin-games";
import type { Rarity } from "@wadzzo/ar-core/ar/types";
import { useEffect, useRef } from "react";

import { cameraFrustum } from "~/lib/ar/projection";

/**
 * ── /play ──────────────────────────────────────────────────────────────────
 *
 * The page the phone app opens in a WebView over its AR camera, so it plays the very same collect
 * games as the web (docs/collect-games) and gets new ones without an app release.
 *
 *   page → app   { type: "hello" }            ready to be told what to play
 *   app  → page  window.wadzzoPlay(config)    the pin and its game
 *   app  → page  window.wadzzoStop()          take the game away; the page stays ready for the next
 *   app  → page  window.wadzzoView(position, forward, up)   where the phone is, as it moves
 *   page → app   { type: "started" }          the game is on screen
 *   page → app   { type: "buzz", pattern }    vibrate (a WebView can't on iPhone)
 *   page → app   { type: "win" } | { type: "close" }
 *
 * The pin comes from the app, never from the address, so a link can't put words on this site.
 * Winning only tells the app to collect: the server checks that as always.
 */
interface PlayConfig {
  game: string;
  title: string;
  rarity?: Rarity;
  imageUrl?: string | null;
  sound?: boolean;
  haptics?: boolean;
  /** Room for the notch and the home bar, in points. */
  top?: number;
  bottom?: number;
}

type Vec = ArView["forward"];
type Bridge = {
  ReactNativeWebView?: { postMessage: (msg: string) => void };
  wadzzoPlay?: (config: PlayConfig) => void;
  wadzzoStop?: () => void;
  wadzzoView?: (position: Vec, forward: Vec, up: Vec) => void;
};

/** The phone's AR camera picture, held upright (3:4). */
const CAMERA_ASPECT = 3 / 4;

export default function PlayPage() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const w = window as unknown as Bridge;
    const post = (message: object) => w.ReactNativeWebView?.postMessage(JSON.stringify(message));
    let game: PlayHandle | undefined;
    let view: ArView | null = null;
    w.wadzzoView = (position, forward, up) => {
      const { vFovDeg } = cameraFrustum(window.innerWidth, window.innerHeight, CAMERA_ASPECT);
      view = { position, forward, up, fov: vFovDeg };
    };
    w.wadzzoPlay = (c) => {
      if (!host.current) return;
      game?.close();
      game = playPinGame(host.current, {
        game: c.game,
        pin: {
          title: c.title,
          rarity: c.rarity,
          imageUrl: c.imageUrl ? `/api/proxy-image?url=${encodeURIComponent(c.imageUrl)}` : null,
        },
        view: () => view, // the app's AR camera is behind this page
        sound: c.sound,
        buzz: c.haptics ? (pattern) => post({ type: "buzz", pattern }) : null,
        insets: { top: `${c.top ?? 0}px`, bottom: `${c.bottom ?? 0}px` },
        onWin: () => post({ type: "win" }),
        onClose: () => post({ type: "close" }),
      });
      post({ type: "started" });
    };
    w.wadzzoStop = () => {
      game?.close();
      game = undefined;
      view = null;
    };
    post({ type: "hello" });
    return () => {
      delete w.wadzzoPlay;
      delete w.wadzzoView;
      delete w.wadzzoStop;
      game?.close();
    };
  }, []);

  return <div ref={host} className="fixed inset-0 overflow-hidden" />;
}
