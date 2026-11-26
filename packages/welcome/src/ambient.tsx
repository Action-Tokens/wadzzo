"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { CSSProperties } from "react";

import { platformBranding } from "@wadzzo/platform/branding";
import { cn } from "@wadzzo/ui/lib/cn";

/** "Collect the real world", from the app title ("Wadzzo AR — Collect the real world"). */
const TAGLINE = platformBranding.arAppTitle.split("—")[1]?.trim() ?? "";

/**
 * The living background, in the platform's own greens only (deep, brand and
 * hot) over its near-black, so it reads as the app glowing rather than a new
 * palette. The colour shift is the greens trading places: deep green takes
 * over, then the bright green, on slow offset loops. A vignette keeps the
 * middle calm for reading. Still with reduced motion.
 */
export function Ambient({ active, bloom }: { active: boolean; bloom: boolean }) {
  const reduced = useReducedMotion();
  const loop = (duration: number, delay = 0) => ({
    duration,
    delay,
    repeat: Infinity,
    repeatType: "mirror" as const,
    ease: "easeInOut" as const,
  });
  const glow = (
    className: string,
    color: string,
    path: { x?: string[]; y?: string[]; scale?: number[]; opacity: number[] },
    duration: number,
    delay = 0,
  ) => (
    <motion.span
      className={cn("absolute rounded-full blur-[60px]", className)}
      style={{ background: color, opacity: path.opacity[0] }}
      animate={reduced ? undefined : path}
      transition={loop(duration, delay)}
    />
  );
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Lighter on the light theme: dark greens turn grey when blurred over a pale page. */}
      <div className="absolute inset-0 opacity-30 saturate-200 dark:opacity-100 dark:saturate-100">
        <motion.div
          className="absolute inset-0"
          animate={{ opacity: active ? 1 : 0.75 }}
          transition={{ duration: 1.2 }}
        >
          {/* A faint ring of green light turning slowly behind everything. */}
          <motion.span
            className="absolute top-1/2 left-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2 opacity-[0.18] blur-[70px]"
            style={{
              background:
                "conic-gradient(from 0deg, hsl(var(--ar-green-ink)), hsl(var(--ar-green-deep)), hsl(var(--ar-green)), hsl(var(--ar-green-ink)), hsl(var(--ar-green-deep)), hsl(var(--ar-green-ink)))",
            }}
            animate={reduced ? undefined : { rotate: 360 }}
            transition={{ duration: 60, repeat: Infinity, ease: "linear" }}
          />
          {/* Top light: deep and bright green trade places. */}
          {glow(
            "-top-[12%] left-1/2 h-[38%] w-[95%] -translate-x-1/2",
            "hsl(var(--ar-green-deep))",
            { opacity: [0.75, 0.2], scale: [1, 1.15], x: ["-10%", "10%"] },
            12,
          )}
          {glow(
            "-top-[10%] left-1/2 h-[30%] w-[75%] -translate-x-1/2",
            "hsl(var(--ar-green))",
            { opacity: [0.08, 0.38], scale: [1.1, 0.9], x: ["10%", "-10%"] },
            12,
          )}
          {/* Bottom corners, slower and offset. */}
          {glow(
            "-bottom-[12%] -left-[25%] h-[40%] w-[75%]",
            "hsl(var(--ar-green-deep))",
            { opacity: [0.25, 0.7], x: ["0%", "20%"], y: ["0%", "-10%"] },
            17,
            2,
          )}
          {glow(
            "-right-[25%] -bottom-[8%] h-[35%] w-[70%]",
            "hsl(var(--ar-green))",
            { opacity: [0.26, 0.05], x: ["0%", "-20%"], y: ["0%", "-10%"] },
            15,
            4,
          )}
          {/* A small hot spark wandering through the middle. */}
          {glow(
            "top-[38%] left-[25%] h-[20%] w-[45%]",
            "hsl(var(--ar-green-hot))",
            { opacity: [0.04, 0.16], x: ["-30%", "60%"], y: ["20%", "-40%"], scale: [0.8, 1.2] },
            10,
          )}
        </motion.div>
      </div>
      <div
        className="ar-grid absolute inset-0 opacity-25"
        style={{ maskImage: "radial-gradient(ellipse at 50% 0%, black, transparent 75%)" }}
      />
      <ScatterWords />
      {/* Calm the middle so the conversation reads well. */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 75% 55% at 50% 70%, hsl(var(--ar-bg) / 0.55), hsl(var(--ar-bg) / 0.15) 70%, transparent)",
        }}
      />
      {bloom && !reduced && (
        <motion.span
          className="absolute top-1/2 left-1/2 aspect-square w-[90%] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[70px]"
          style={{ background: "hsl(var(--ar-green) / 0.35)" }}
          initial={{ scale: 0.2, opacity: 0 }}
          animate={{ scale: [0.2, 1.2, 1], opacity: [0, 1, 0.6] }}
          transition={{ duration: 1.4, ease: "easeOut" }}
        />
      )}
    </div>
  );
}

/**
 * Words scattered over the background, after the Action Tokens loader: the
 * platform name huge and faint, then the app's own words in four looks
 * (o = outline, n = neon, f = faint solid, m = small mono), each with its own
 * size and tilt. Still, and fixed so server and client draw the same thing.
 * The name, hashtag and tagline come from the platform branding.
 *
 * [text, left %, top %, size (% of screen width), turn (deg), look]
 */
type Look = "o" | "n" | "f" | "m";
const NAME = platformBranding.name.toUpperCase();
const SCATTER: [string, number, number, number, number, Look][] = [
  [NAME, -6, 5, 30, -8, "f"],
  [NAME, 26, 44, 26, -8, "o"],
  ["Drops", 60, 3, 12, 6, "o"],
  ["AR", 80, 20, 16, -4, "n"],
  ["Explore", 30, 17, 7, 4, "f"],
  [TAGLINE, 6, 31, 0, 0, "m"],
  [platformBranding.hashtag, 54, 35, 7, -3, "n"],
  ["Collect", 2, 60, 11, 5, "n"],
  ["IRL", 82, 58, 9, -6, "f"],
  ["Pins", 68, 71, 11, 8, "o"],
  ["Claim it.", 4, 80, 8, -6, "f"],
  ["Live in AR", 58, 90, 0, 0, "m"],
  ["Own it.", 34, 93, 7, 3, "o"],
];

const LOOK: Record<Look, CSSProperties> = {
  o: { color: "transparent", WebkitTextStroke: "1px hsl(var(--ar-text) / 0.16)" },
  n: { color: "hsl(var(--ar-green) / 0.2)", textShadow: "0 0 24px hsl(var(--ar-green) / 0.3)" },
  f: { color: "hsl(var(--ar-text) / 0.05)" },
  m: { color: "hsl(var(--ar-text) / 0.28)" },
};

function ScatterWords() {
  return (
    <div className="[container-type:size] absolute inset-0 select-none">
      {SCATTER.filter(([text]) => text).map(([text, left, top, size, turn, look], i) => (
        <span
          key={`${text}-${i}`}
          className={cn(
            "absolute whitespace-nowrap",
            look === "m"
              ? "font-mono text-[10px] tracking-[0.32em] uppercase"
              : "font-hud leading-[0.9] font-bold uppercase",
          )}
          style={{
            left: `${left}%`,
            top: `${top}%`,
            fontSize: look === "m" ? undefined : `clamp(${size * 2}px, ${size}cqw, ${size * 9}px)`,
            rotate: `${turn}deg`,
            ...LOOK[look],
          }}
        >
          {text}
        </span>
      ))}
    </div>
  );
}
