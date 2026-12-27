import type { PinGameId, SURPRISE_GAME } from "@wadzzo/ar-core/ar/games";
import { cn } from "@wadzzo/ui/lib/cn";
import type { ReactNode } from "react";

const GREEN = "#3df08c";
const GOLD = "#ffc94d";
const PALE = "#d9ffe8";

/** The pin, as it looks in every one of the pictures. */
const Pin = ({ x, y, r = 4 }: { x: number; y: number; r?: number }) => (
  <>
    <circle cx={x} cy={y} r={r} fill={GOLD} stroke="none" />
    <circle cx={x} cy={y} r={r * 0.5} fill="#a8660c" stroke="none" />
  </>
);

/** A small picture of each game, drawn on a 40 x 40 tile. Lines are green unless they say so. */
const PICTURES: Record<PinGameId | typeof SURPRISE_GAME | "none", ReactNode> = {
  // The pin, tapped.
  none: (
    <>
      <circle cx="20" cy="20" r="12" strokeDasharray="4 4.4" />
      <Pin x={20} y={20} r={6.5} />
    </>
  ),
  surprise: (
    <>
      <rect x="9" y="19" width="22" height="12.5" rx="2" />
      <path d="M7.5 14.5h25V19h-25z" />
      <path
        d="M20 14.5v17M20 14.5c-7 0-8-6.5-4.5-6.5S20 14.5 20 14.5s1-6.5 4.5-6.5 2.5 6.5-4.5 6.5z"
        stroke={GOLD}
      />
    </>
  ),
  // A slingshot with the net pulled back, and the pin above it.
  sling: (
    <>
      <path d="M20 33v-7M20 26c-6 0-8-3-8-9M20 26c6 0 8-3 8-9" strokeWidth="3" />
      <path d="M12 17l8 5 8-5" stroke={PALE} strokeWidth="1.5" />
      <Pin x={20} y={10} />
    </>
  ),
  // Pegs, and three cups at the bottom.
  plinko: (
    <>
      {[
        [13, 17],
        [20, 17],
        [27, 17],
        [16.5, 22.5],
        [23.5, 22.5],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" fill={PALE} stroke="none" />
      ))}
      <path d="M8.5 26.5V32h23v-5.5M16 27v5M24 27v5" />
      <Pin x={20} y={10} r={3.6} />
    </>
  ),
  // A safe door with its dial.
  safe: (
    <>
      <rect x="8" y="8" width="24" height="22" rx="3" />
      <path d="M12 30v2.5M28 30v2.5" />
      <circle cx="20" cy="19" r="6.5" stroke={GOLD} />
      <path d="M20 19l3-3.5" stroke={GOLD} />
      <circle cx="20" cy="19" r="1.3" fill={GOLD} stroke="none" />
    </>
  ),
  // A claw on its cable, over the pin.
  crane: (
    <>
      <path d="M9 7.5h22" />
      <path d="M20 7.5V13" stroke={PALE} />
      <path d="M16.5 13h7v3h-7z" fill={GREEN} />
      <path d="M17 16c-5 1-6 5-4 9.5M23 16c5 1 6 5 4 9.5" />
      <Pin x={20} y={29} />
    </>
  ),
  // The pin inside a cracked block of ice.
  ice: (
    <>
      <path
        d="M10 12l5-4h12l4 5v15l-4 4H13l-4-4z"
        stroke="#9fdcf5"
        fill="#63c6f2"
        fillOpacity=".25"
      />
      <Pin x={20} y={21} r={4.5} />
      <path d="M27 8l-3 5 3 2-2 4M31 24l-4 1-1 4" stroke="#fff" strokeWidth="1.5" />
    </>
  ),
  // The ring of light closing on the gold line round the pin.
  mint: (
    <>
      <circle cx="20" cy="20" r="12.5" />
      <circle cx="20" cy="20" r="8.3" stroke={GOLD} strokeWidth="1.5" />
      <Pin x={20} y={20} />
    </>
  ),
  // Three domes, the middle one lifted off the pin.
  domes: (
    <>
      <path d="M6 30a4.5 5 0 0 1 9 0zM25 30a4.5 5 0 0 1 9 0z" fill={GREEN} fillOpacity=".3" />
      <path d="M14.5 17.5a5.5 6 0 0 1 11 0z" fill={GREEN} fillOpacity=".3" />
      <circle cx="20" cy="9.5" r="1.3" fill={GOLD} stroke="none" />
      <Pin x={20} y={26.5} r={3.5} />
      <path d="M5 33h30" />
    </>
  ),
  // Slabs stacked up to the pin.
  tower: (
    <>
      <path d="M10 27.5h20v5H10z" fill={GREEN} fillOpacity=".3" />
      <path d="M12.5 22.5h15v5h-15z" fill={GREEN} fillOpacity=".3" />
      <path d="M16 17.5h12v5H16z" fill={GREEN} fillOpacity=".3" />
      <Pin x={21} y={10.5} />
    </>
  ),
  // A brush clearing earth off the pin.
  dig: (
    <>
      <path d="M6 24c4-3 8 1 12-1s8-3 16 0v9H6z" fill="#7d5d3b" stroke="#a87f52" />
      <Pin x={15} y={23} r={5} />
      <path d="M32 8l-5 6" stroke={PALE} strokeWidth="3" />
      <path d="M24.5 12.5l5 4-5 5.5-4.5-3.5z" fill={GOLD} stroke={GOLD} />
    </>
  ),
  // Rings with their gold bars up.
  rings: (
    <>
      <circle cx="20" cy="21" r="13" />
      <circle cx="20" cy="21" r="8" />
      <path d="M20 6v5M20 11.5v4" stroke={GOLD} strokeWidth="3" />
      <Pin x={20} y={21} r={3.5} />
    </>
  ),
  // A wheel with pegs in it, and one on its way.
  wheel: (
    <>
      <circle cx="20" cy="17" r="7" />
      <path d="M13.5 14L8 11.5M26.5 14l5.5-2.5M20 10V5" stroke={PALE} />
      <circle cx="7.5" cy="11.3" r="1.8" fill={GREEN} stroke="none" />
      <circle cx="32.5" cy="11.3" r="1.8" fill={GREEN} stroke="none" />
      <Pin x={20} y={17} r={3} />
      <path d="M20 27v5" stroke={GOLD} />
      <circle cx="20" cy="33.5" r="2" fill={GOLD} stroke="none" />
    </>
  ),
  // The pin coming down on its rockets.
  lander: (
    <>
      <Pin x={20} y={13} r={5.5} />
      <path d="M11 9.5V17M29 9.5V17" stroke={PALE} strokeWidth="3" />
      <path d="M11 21v4M29 21v4" stroke={GOLD} />
      <path d="M9 32.5h22" strokeWidth="3" />
    </>
  ),
  // Four pads round the pin.
  tones: (
    <>
      <path d="M22 7.5A12.5 12.5 0 0 1 32.5 18H27a7 7 0 0 0-5-5z" fill={GREEN} />
      <path d="M18 7.5A12.5 12.5 0 0 0 7.5 18H13a7 7 0 0 1 5-5z" fill={GOLD} stroke={GOLD} />
      <path d="M18 32.5A12.5 12.5 0 0 1 7.5 22H13a7 7 0 0 0 5 5z" fill="#58b7ff" stroke="#58b7ff" />
      <path
        d="M22 32.5A12.5 12.5 0 0 0 32.5 22H27a7 7 0 0 1-5 5z"
        fill="#ff7a66"
        stroke="#ff7a66"
      />
      <Pin x={20} y={20} r={3} />
    </>
  ),
  // Shelves with gaps, the pin at the top and the cup at the bottom.
  maze: (
    <>
      <rect x="7" y="7" width="26" height="26" rx="2.5" />
      <path d="M7 16h17M16 24.5h17" stroke={GOLD} />
      <Pin x={12.5} y={11.5} r={2.8} />
      <circle cx="26" cy="20.3" r="1.8" fill="#ff7a66" stroke="none" />
      <circle cx="12.5" cy="28.7" r="2.3" stroke={PALE} strokeWidth="1.5" />
    </>
  ),
  // A lane up to a circle.
  slide: (
    <>
      <circle cx="20" cy="12.5" r="6.5" fill={GREEN} fillOpacity=".25" />
      <circle cx="20" cy="12.5" r="1.8" fill={PALE} stroke="none" />
      <path d="M16.5 25l3.5-3.2 3.5 3.2" stroke={PALE} />
      <Pin x={20} y={31} />
      <path d="M8.5 6v28M31.5 6v28" strokeWidth="1.5" />
    </>
  ),
  // Nine tiles, one missing.
  mosaic: (
    <>
      <path
        d="M8 8h7v7H8zM16.5 8h7v7h-7zM25 8h7v7h-7zM8 16.5h7v7H8zM25 16.5h7v7h-7zM8 25h7v7H8zM16.5 25h7v7h-7z"
        fill={GREEN}
        fillOpacity=".3"
        strokeWidth="1.5"
      />
      <path d="M16.5 16.5h7v7h-7z" fill={GOLD} stroke={GOLD} strokeWidth="1.5" />
      <path d="M25 25h7v7h-7z" strokeDasharray="1.5 2.5" strokeWidth="1.5" />
    </>
  ),
  // Light off two mirrors onto the pin.
  mirrors: (
    <>
      <path d="M6 11h20v18H16" stroke={PALE} />
      <path d="M22.5 7.5l7 7M22.5 32.5l7-7" strokeWidth="3" />
      <Pin x={12} y={29} r={4.5} />
    </>
  ),
  // A pot pouring gold into a mould.
  foundry: (
    <>
      <path d="M8 13l11-6 3 8-8 6z" fill={GREEN} fillOpacity=".3" />
      <path d="M22.5 15.5V25" stroke={GOLD} strokeWidth="3" />
      <path d="M12 24v5a4 4 0 0 0 4 4h11a4 4 0 0 0 4-4v-5" />
      <path
        d="M14.5 28.5h14v1a1.5 1.5 0 0 1-1.5 1.5H16a1.5 1.5 0 0 1-1.5-1.5z"
        fill={GOLD}
        stroke={GOLD}
        strokeWidth="1"
      />
    </>
  ),
  // Foil with its corner turned back.
  peel: (
    <>
      <path d="M8 8h13L32 19v13H8z" fill={GREEN} fillOpacity=".25" />
      <path d="M21 8v11h11z" fill={PALE} stroke={PALE} />
      <Pin x={29.5} y={10.5} r={3.6} />
    </>
  ),
  // A scale, the pin in one pan and a weight in the other.
  balance: (
    <>
      <path d="M20 8v24M14 32h12M8 12h24" />
      <path d="M8 12v9M32 12v9M4.5 24.5h7M28.5 24.5h7" stroke={PALE} strokeWidth="1.5" />
      <Pin x={8} y={20.5} r={3.4} />
      <path d="M29.7 18h4.6l.8 5.5h-6.2z" fill={GREEN} />
    </>
  ),
  // Two gears that mesh.
  gears: (
    <>
      <circle cx="14.5" cy="16" r="6" strokeWidth="2.5" />
      <circle
        cx="14.5"
        cy="16"
        r="8.3"
        strokeWidth="2.2"
        strokeDasharray="2.5 4.020"
        strokeLinecap="butt"
      />
      <circle cx="27.5" cy="26.5" r="4.2" stroke={GOLD} strokeWidth="2.5" />
      <circle
        cx="27.5"
        cy="26.5"
        r="6.3"
        stroke={GOLD}
        strokeWidth="2.2"
        strokeDasharray="2.3 4.3"
        strokeLinecap="butt"
      />
    </>
  ),
  // Cables crossing to their sockets.
  patch: (
    <>
      <path d="M10 11c10 0 9 18 20 18" />
      <path d="M10 29c10 0 9-18 20-18" stroke={GOLD} />
      <circle cx="9" cy="11" r="2.5" fill={GREEN} />
      <circle cx="9" cy="29" r="2.5" fill={GOLD} stroke={GOLD} />
      <circle cx="31" cy="11" r="3" stroke={PALE} />
      <circle cx="31" cy="29" r="3" stroke={PALE} />
    </>
  ),
  // The pin floating in a tank.
  float: (
    <>
      <path
        d="M8 22c4-3 8 3 12 0s8 3 12 0v10H8z"
        fill="#58b7ff"
        fillOpacity=".45"
        stroke="#58b7ff"
      />
      <path d="M8 8v24h24V8" />
      <Pin x={20} y={18.5} r={5} />
    </>
  ),
  // The pin on a rope, over a wheel.
  winch: (
    <>
      <path d="M20 5v8" stroke={PALE} />
      <Pin x={20} y={14.5} r={4} />
      <circle cx="20" cy="28" r="6.5" />
      <path d="M20 21.500v13M13.5 28h13" strokeWidth="1.5" />
      <circle cx="26.5" cy="28" r="2" fill={GOLD} stroke="none" />
    </>
  ),
  // The pin against the wheel, with sparks.
  polish: (
    <>
      <circle cx="16" cy="15" r="8.5" fill={GREEN} fillOpacity=".25" />
      <circle cx="16" cy="15" r="2.5" />
      <Pin x={26} y={27.5} r={5.5} />
      <path
        d="M27 17l4-1.500M27.5 12l3.5-3M15 27l-3 4M19.5 28.500l-1 4"
        stroke={GOLD}
        strokeWidth="1.8"
      />
    </>
  ),
  // A gauge with its needle in the green.
  pressure: (
    <>
      <path d="M9.6 28a12.5 12.5 0 1 1 20.8 0" stroke={PALE} />
      <path d="M22.5 9.300A12.5 12.5 0 0 1 31.5 17" strokeWidth="4.5" strokeLinecap="butt" />
      <path d="M20 21.500l6-7" stroke={GOLD} strokeWidth="2.5" />
      <circle cx="20" cy="21.5" r="2" fill={GOLD} stroke="none" />
      <path d="M15 32h10" />
    </>
  ),
  // Bolts at different heights, one on the line.
  lockpick: (
    <>
      <path d="M9 21v11M16.3 12v20M23.7 24v8M31 18v14" strokeWidth="4.5" />
      <path d="M6 10h28" stroke={GOLD} />
    </>
  ),
  // Two waves, nearly on each other.
  tuner: (
    <>
      <path d="M6 20c3.5-13 8-13 11.5 0s8 13 11.5 0 3-7 5-7" stroke={GOLD} strokeOpacity=".75" />
      <path d="M6 20c3.5-7 8-7 11.5 0s8 7 11.5 0 3-4 5-4" strokeWidth="2.5" />
    </>
  ),
  // Pins on a belt, one under the glass.
  belt: (
    <>
      <path d="M6 31h28" strokeWidth="3" />
      <Pin x={9.5} y={24.5} r={3.6} />
      <circle cx="31" cy="24.5" r="3.6" fill="#7c93a0" stroke="none" />
      <circle cx="19.5" cy="17" r="7" stroke={PALE} />
      <Pin x={19.5} y={17} r={4} />
      <path d="M24.5 12l4.5-5" stroke={PALE} />
    </>
  ),
  // A broken pin with one piece still out.
  restore: (
    <>
      <path d="M18 21V9.500A11.5 11.5 0 1 0 29.5 21z" fill={GOLD} fillOpacity=".85" stroke={GOLD} />
      <path d="M18 21l-8 8" stroke="#0c2f2a" />
      <path d="M22.5 16.500V6.500a10 10 0 0 1 10 10z" fill={GREEN} fillOpacity=".4" />
    </>
  ),
};

/** The picture of a collect game, for lists. `null` is no game. */
export function CollectGameIcon({
  game,
  className,
}: {
  game: keyof typeof PICTURES | null;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden
      className={cn("size-10 shrink-0 rounded-lg", className)}
      fill="none"
      stroke={GREEN}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="40" height="40" fill="#0c2f2a" stroke="none" />
      {PICTURES[game ?? "none"]}
    </svg>
  );
}
