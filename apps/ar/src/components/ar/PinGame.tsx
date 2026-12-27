import type { ArPin } from "@wadzzo/ar-core/ar/types";
import { imageOrPlatform } from "@wadzzo/platform/branding";
import { useEffect, useRef } from "react";

import { useSettings } from "~/lib/ar/store";
import { arView } from "~/lib/ar/view";

/**
 * The game a fan plays to collect a pin (docs/collect-games), standing at one spot in the AR
 * view. It stays on screen after the win, showing the pin, until the parent takes it away once the
 * server answered.
 * The games (and their share of three.js) are only downloaded when the first one is opened.
 */
export function PinGame({
  pin,
  onWin,
  onClose,
  onFailed,
}: {
  pin: ArPin;
  onWin: () => void;
  onClose: () => void;
  /** The game couldn't be downloaded. */
  onFailed: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const cb = useRef({ onWin, onClose, onFailed });
  useEffect(() => {
    cb.current = { onWin, onClose, onFailed };
  }, [onWin, onClose, onFailed]);

  const first = useRef(pin);
  useEffect(() => {
    const p = first.current;
    let gone = false;
    let close: (() => void) | undefined;
    import("@wadzzo/pin-games")
      .then(({ playPinGame }) => {
        if (gone || !host.current) return;
        const { sound, haptics } = useSettings.getState();
        const game = playPinGame(host.current, {
          game: p.game?.id ?? "",
          pin: {
            title: p.title,
            rarity: p.rarity,
            // Through our own server: a picture from another site can't be used in 3D.
            imageUrl: `/api/proxy-image?url=${encodeURIComponent(imageOrPlatform(p.imageUrl))}`,
          },
          view: () => arView.read(),
          sound,
          buzz: haptics ? undefined : null,
          insets: { top: "var(--ar-top-inset)", bottom: "var(--ar-safe-bottom)" },
          onWin: () => cb.current.onWin(),
          onClose: () => cb.current.onClose(),
        });
        close = () => game.close();
      })
      .catch((err: unknown) => {
        console.error("Couldn't open the collect game:", err);
        if (!gone) cb.current.onFailed();
      });
    return () => {
      gone = true;
      close?.();
    };
  }, []);

  return <div ref={host} className="absolute inset-0 z-40" />;
}
