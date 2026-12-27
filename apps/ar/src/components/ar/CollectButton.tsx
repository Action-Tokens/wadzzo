import { motion, useReducedMotion } from "framer-motion";
import { Gamepad2, HandGrab, Loader2, RotateCw } from "lucide-react";
import { useState } from "react";

const SHADOW = { textShadow: "0 1px 4px rgba(0,0,0,0.85)" };

/**
 * The AR screen's collect action, the same as the phone app's (`apps/mobile/src/components/ar/
 * CollectButton.tsx`): a round green "grab it" button with COLLECT and the pin's name under it. A
 * ring pulses out from it while it waits, a tap pushes it in with a burst, and while the server
 * records the collect (`busy`) it shows a spinner and can't be pressed again.
 *
 * A pin with a game (docs/collect-games) says what the fan is about to do instead: "Launch a net".
 * Once that game is won but the collect didn't go through, it says "Try again".
 */
export function CollectButton({
  title,
  verb,
  retry,
  busy,
  onClick,
}: {
  title: string;
  verb?: string;
  retry?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  const still = useReducedMotion();
  const [taps, setTaps] = useState(0);
  const action = retry ? "Try again" : (verb ?? "Collect");
  const Icon = busy ? Loader2 : retry ? RotateCw : verb ? Gamepad2 : HandGrab;
  return (
    <motion.button
      type="button"
      disabled={busy}
      whileTap={{ scale: 0.88 }}
      transition={{ type: "spring", stiffness: 520, damping: 14, mass: 0.6 }}
      onClick={() => {
        setTaps((n) => n + 1);
        onClick();
      }}
      aria-label={busy ? `Collecting ${title}` : `${action}: ${title}`}
      aria-busy={busy}
      className="group mx-auto flex w-46 flex-col items-center focus-visible:outline-hidden"
    >
      <span className="relative grid size-23 place-items-center">
        {/* Waiting: grows and fades, again and again. Busy: stays and glows. */}
        <motion.span
          key={busy ? "busy" : "waiting"}
          aria-hidden
          className="absolute inset-0 rounded-full border-[2.5px] border-[#6cf651]"
          initial={{ opacity: 0.8, scale: busy || still ? 1 : 0.86 }}
          animate={
            still
              ? undefined
              : busy
                ? { opacity: [0.35, 0.95, 0.35] }
                : { opacity: [0.8, 0], scale: [0.86, 1.16] }
          }
          transition={{ duration: busy ? 1.04 : 1.6, ease: "easeOut", repeat: Infinity }}
        />
        {taps > 0 && !still && (
          <motion.span
            key={taps}
            aria-hidden
            className="absolute size-19 rounded-full bg-[#45d85e]/50"
            initial={{ opacity: 0.9, scale: 1 }}
            animate={{ opacity: 0, scale: 1.6 }}
            transition={{ duration: 0.48, ease: "easeOut" }}
          />
        )}
        <span className="relative grid size-19 place-items-center rounded-full border-3 border-white/85 bg-linear-160 from-[#d2ffa8] via-[#45d85e] to-[#1fa443] text-[#04210d] shadow-[0_0_18px_rgba(108,246,81,0.6)] group-focus-visible:ring-4 group-focus-visible:ring-white">
          <Icon aria-hidden className={busy ? "size-7 animate-spin" : "size-8"} strokeWidth={2.4} />
        </span>
      </span>
      {/* Bright in both themes: it is read over the camera, not over the app. */}
      <span
        className="font-hud mt-0.5 text-[13px] font-bold tracking-[1.8px] whitespace-nowrap text-[#8dff6a] uppercase"
        style={SHADOW}
      >
        {busy ? "Collecting…" : action}
      </span>
      <span
        className="max-w-full truncate px-1.5 pb-1.5 text-[11px] font-semibold text-white"
        style={SHADOW}
      >
        {title}
      </span>
    </motion.button>
  );
}
