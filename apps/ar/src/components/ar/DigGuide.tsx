import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import type { DigStage } from "@wadzzo/ar-core/ar/seek";

const WORDS = {
  find: { title: "Treasure is close", note: "Turn to find the light" },
  ground: { title: "Point at the ground", note: "Hold it there to dig" },
} as const;

/** A phone tipping forward over the ground. */
function TippingPhone() {
  const still = useReducedMotion();
  return (
    <svg viewBox="0 0 48 48" aria-hidden className="size-8 shrink-0">
      <path d="M5 42h38" stroke="#ffb629" strokeWidth="3" strokeLinecap="round" />
      <motion.g
        style={{ transformOrigin: "24px 30px" }}
        initial={{ rotate: still ? 55 : 0 }}
        animate={still ? undefined : { rotate: [0, 58, 58, 0] }}
        transition={{ duration: 2.4, times: [0, 0.4, 0.8, 1], repeat: Infinity, ease: "easeInOut" }}
      >
        <rect x="20.5" y="8" width="7" height="24" rx="2.5" fill="white" />
        <path
          d="M31 14v11"
          stroke="white"
          strokeOpacity="0.55"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </motion.g>
    </svg>
  );
}

/**
 * What to do next to get to the shovel: turn to the marked area, then look at the ground (docs/hunts).
 * Small enough to stand beside the hunt's button in the corner.
 */
export function DigGuide({ stage }: { stage: Exclude<DigStage, "dig"> }) {
  return (
    <div role="status" className="pointer-events-none mx-auto w-fit max-w-[184px]">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={stage}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2 }}
          className="flex items-center gap-2 rounded-full bg-[#0b130e]/85 py-1.5 pr-4 pl-2 shadow-lg"
        >
          {stage === "ground" ? (
            <TippingPhone />
          ) : (
            <span aria-hidden className="relative grid size-7 shrink-0 place-items-center">
              <span className="absolute size-6 rounded-full bg-[#ffb629]/40 motion-safe:animate-ping" />
              <span className="size-2.5 rounded-full bg-[#ffb629]" />
            </span>
          )}
          <span className="text-left">
            <span className="block text-[13px] leading-tight font-bold whitespace-nowrap text-white">
              {WORDS[stage].title}
            </span>
            <span className="block text-[11px] leading-snug whitespace-nowrap text-white/80">
              {WORDS[stage].note}
            </span>
          </span>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
