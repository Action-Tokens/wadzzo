"use client";

/**
 * ── Holiday effects ────────────────────────────────────────────────────────
 *
 * Seasonal decoration for the whole site, as an admin sets it (Admin › Settings › Seasons, or
 * Admin › Platforms on Wadzzo; served by `/api/seasonal-themes`). Drop `<HolidayEffects />` once
 * into a root layout.
 *
 * - Christmas: snow (soft flakes and spinning six-armed crystals) in the site's colours, a string
 *   of twinkling lights along the top edge, and Santa's sleigh riding along the lights now and
 *   then, dropping presents.
 * - Happy New Year: fireworks in the site's colours, gold sparkles drifting down, and a small
 *   greeting at the top that visitors can close. Where the two overlap, New Year shows.
 * - Each theme shows only while the admin has it on and the visitor's own date is within its
 *   days, so nothing has to be removed afterwards. Pass `force` to see one on any other day, or
 *   open a page with `?holiday-preview=christmas` (or `newYear`, or `off` to end the preview).
 * - Purely decorative: nothing in it takes a click but the greeting's close button. Put
 *   `<HolidayToggle />` beside the theme switch to let visitors turn it off or on again; the
 *   choice is kept in localStorage and every toggle and decoration on the page follows it at once.
 * - Visitors who ask for reduced motion get the lights (or the greeting) without any movement.
 * - Snow and fireworks are one canvas each, and they stop while the tab is hidden.
 * - It sits under dialogs and sheets (z-index 50) and over page content and headers.
 */

import * as React from "react";
import type { LottiePlayer } from "lottie-web";

import {
  activeSeasonalTheme,
  isSeasonalThemeId,
  newYearGreetingYear,
  parseSeasonalThemes,
  type SeasonalThemeId,
  type SeasonalThemes,
} from "@wadzzo/utils/seasonal-themes";

const STORAGE_KEY = "holiday-effects";
const PREVIEW_KEY = "holiday-effects-preview";
const THEMES_URL = "/api/seasonal-themes";
const Z_INDEX = 45;

type HolidayEffectsProps = {
  /** Show a theme whatever the admin set and the date (`true` means Christmas). */
  force?: boolean | SeasonalThemeId;
  /** How much snow or how many fireworks, 0 to 2. Default 1. */
  density?: number;
  /** The snow's and fireworks' colour, any CSS colour. Default: the site's brand colour. */
  snowColor?: string;
  /** Which top corner the New Year's hanging decorations take: keep it clear of the site's buttons. */
  cornerSide?: "left" | "right";
};

/* ── On / off ──────────────────────────────────────────────────────────── */

const CHANGE_EVENT = "holiday-effects-change";
// Used when localStorage is blocked, so the switch still works for this page.
let enabledInMemory = true;

function readEnabled(): boolean {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === null ? enabledInMemory : stored !== "off";
  } catch {
    return enabledInMemory;
  }
}

function subscribeEnabled(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Turn the decoration on or off, remembered in this browser. */
export function setHolidayEffectsEnabled(enabled: boolean) {
  enabledInMemory = enabled;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Whether the visitor has the decoration on (true on the server and until hydration). */
export function useHolidayEffectsEnabled(): boolean {
  return React.useSyncExternalStore(subscribeEnabled, readEnabled, () => true);
}

/* ── Which theme shows ─────────────────────────────────────────────────── */

// What the admin set, fetched once per page load (the route is cached for a minute).
let seasonalThemes: SeasonalThemes | null = null;
let themesRequested = false;
const themeListeners = new Set<() => void>();
const notifyThemes = () => themeListeners.forEach((listener) => listener());

function requestThemes() {
  if (themesRequested) return;
  themesRequested = true;
  fetch(THEMES_URL, { credentials: "omit" })
    .then((response) => (response.ok ? (response.json() as Promise<unknown>) : null))
    .then((data) => {
      seasonalThemes = parseSeasonalThemes(data);
      notifyThemes();
    })
    .catch(() => {
      // No answer: no decoration on this page.
    });
}

/** `?holiday-preview=…` from the address, kept for the rest of the visit. */
function readPreview(): SeasonalThemeId | null {
  try {
    const asked = new URLSearchParams(window.location.search).get("holiday-preview");
    if (asked === "off") window.sessionStorage.removeItem(PREVIEW_KEY);
    else if (isSeasonalThemeId(asked)) window.sessionStorage.setItem(PREVIEW_KEY, asked);
    const kept = window.sessionStorage.getItem(PREVIEW_KEY);
    return isSeasonalThemeId(kept) ? kept : null;
  } catch {
    return null;
  }
}

function subscribeThemes(onChange: () => void) {
  themeListeners.add(onChange);
  requestThemes();
  // The day can turn while the page is open (30 to 31 December brings New Year in).
  const timer = window.setInterval(onChange, 10 * 60_000);
  return () => {
    themeListeners.delete(onChange);
    window.clearInterval(timer);
  };
}

const forcedTheme = (force: boolean | SeasonalThemeId | undefined): SeasonalThemeId | null =>
  typeof force === "string" ? force : force ? "christmas" : null;

/**
 * The theme showing today by the visitor's clock, as the admin set it: "christmas", "newYear" or
 * null (null on the server and until the settings arrive).
 */
export function useSeasonalTheme(force?: boolean | SeasonalThemeId): SeasonalThemeId | null {
  const forced = forcedTheme(force);
  return React.useSyncExternalStore(
    subscribeThemes,
    () => forced ?? readPreview() ?? activeSeasonalTheme(seasonalThemes),
    () => null,
  );
}

/** Whether any seasonal theme shows today (false on the server and until the settings arrive). */
export function useHolidaySeason(force?: boolean | SeasonalThemeId): boolean {
  return useSeasonalTheme(force) !== null;
}

function useReducedMotion(): boolean {
  return React.useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

type HolidayToggleProps = {
  /** Classes for the button; it carries `data-on` while the decoration is on. */
  className?: string;
  /** Classes for the icon (a snowflake at Christmas, sparkles at New Year). */
  iconClassName?: string;
  /** Show the toggle whatever the admin set and the date. */
  force?: boolean | SeasonalThemeId;
};

/**
 * A button that turns the seasonal decoration off and on. It renders nothing while no theme
 * shows. Unstyled: the host gives it the look of the controls around it.
 */
export function HolidayToggle({ className, iconClassName, force }: HolidayToggleProps) {
  const enabled = useHolidayEffectsEnabled();
  const theme = useSeasonalTheme(force);
  if (!theme) return null;
  const label = enabled ? "Turn off holiday decorations" : "Turn on holiday decorations";
  const Icon = theme === "newYear" ? SparklesIcon : SnowflakeIcon;
  return (
    <button
      type="button"
      className={className}
      data-on={enabled ? "" : undefined}
      aria-pressed={enabled}
      aria-label={label}
      title={label}
      onClick={() => setHolidayEffectsEnabled(!enabled)}
    >
      <Icon className={iconClassName} />
    </button>
  );
}

/* ── The decoration ────────────────────────────────────────────────────── */

export function HolidayEffects({
  force,
  density = 1,
  snowColor,
  cornerSide = "right",
}: HolidayEffectsProps) {
  // The date, the settings and the stored choice are the visitor's, so all of this waits for the client.
  const theme = useSeasonalTheme(force);
  const enabled = useHolidayEffectsEnabled();
  const reducedMotion = useReducedMotion();

  if (!theme || !enabled) return null;

  if (theme === "newYear") {
    return (
      <>
        <style>{HOLIDAY_CSS}</style>
        {!reducedMotion && <Fireworks density={density} color={snowColor} />}
        <CornerLights side={cornerSide} still={reducedMotion} />
        <NewYearGreeting
          year={seasonalThemes ? newYearGreetingYear(seasonalThemes) : nextYear()}
          still={reducedMotion}
        />
      </>
    );
  }

  return (
    <>
      <style>{HOLIDAY_CSS}</style>
      <HolidayLights still={reducedMotion} />
      {!reducedMotion && <Snowfall density={density} color={snowColor} />}
      {!reducedMotion && <SantaFlyby />}
    </>
  );
}

/** The year a New Year greeting names when the settings don't say: the one about to begin. */
function nextYear(now: Date = new Date()) {
  return now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1;
}

/* ── Snow ──────────────────────────────────────────────────────────────── */

type Flake = {
  x: number;
  y: number;
  size: number;
  fall: number;
  sway: number;
  phase: number;
  spin: number;
  alpha: number;
  /** Six-armed crystal flakes turn as they fall; the rest are soft round flakes. */
  crystal: boolean;
  angle: number;
  turn: number;
};

/** Share of flakes drawn as six-armed crystals. */
const CRYSTAL_SHARE = 0.5;

type Rgb = [number, number, number];

/** The site's own colours that the snow takes on, tried in order. */
const BRAND_COLOR_SOURCES = [
  "var(--bc-primary)",
  "hsl(var(--ar-accent))",
  "hsl(var(--primary))",
  "var(--primary)",
];
/** Used when the site has none of them: an icy blue. */
const FALLBACK_SNOW: Rgb = [150, 182, 224];

const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${r},${g},${b},${a})`;
const mix = (from: Rgb, to: Rgb, t: number): Rgb =>
  from.map((v, i) => Math.round(v + (to[i]! - v) * t)) as Rgb;
const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** Any CSS colour the browser understands (hex, hsl, oklch…) as plain RGB, by painting it. */
function toRgb(color: string): Rgb | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return a ? [r!, g!, b!] : null;
}

/**
 * The site's brand colour as the current theme sets it. A colour that does not resolve leaves
 * the probe with its parent's sentinel colour, and the next source is tried.
 */
function readBrandColor(override?: string): Rgb | null {
  const sentinel = "rgb(1, 2, 3)";
  const host = document.createElement("span");
  host.style.cssText = `position:absolute;visibility:hidden;color:${sentinel}`;
  const probe = document.createElement("span");
  host.appendChild(probe);
  document.body.appendChild(host);
  try {
    for (const source of override ? [override] : BRAND_COLOR_SOURCES) {
      probe.style.color = "";
      probe.style.color = source;
      const computed = getComputedStyle(probe).color;
      if (probe.style.color && computed !== sentinel) return toRgb(computed);
    }
    return null;
  } finally {
    host.remove();
  }
}

/**
 * The snow's colour for this page: the brand colour, darkened on light pages until it stands
 * out against them (a light yellow or neon green would vanish on white).
 */
function snowTint(onLight: boolean, override?: string): Rgb {
  let tint = readBrandColor(override) ?? FALLBACK_SNOW;
  if (onLight) {
    for (let i = 0; i < 8 && luminance(tint) > 140; i++) tint = mix(tint, BLACK, 0.15);
  }
  return tint;
}

/**
 * One soft flake, drawn once. On dark pages it has a white core with a rim in the site's colour;
 * on light pages, where white would vanish, it is the site's colour (darkened) with a pale core.
 */
function makeFlakeSprite(onLight: boolean, tint: Rgb): HTMLCanvasElement {
  const size = 64;
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const r = size / 2;
  const glow = ctx.createRadialGradient(r, r, 0, r, r, r);
  if (onLight) {
    glow.addColorStop(0, rgba(mix(tint, WHITE, 0.75), 1));
    glow.addColorStop(0.45, rgba(mix(tint, WHITE, 0.35), 1));
    glow.addColorStop(0.72, rgba(tint, 0.55));
    glow.addColorStop(1, rgba(tint, 0));
  } else {
    glow.addColorStop(0, rgba(WHITE, 1));
    glow.addColorStop(0.42, rgba(mix(tint, WHITE, 0.75), 0.95));
    glow.addColorStop(0.65, rgba(tint, 0.6));
    glow.addColorStop(1, rgba(tint, 0));
  }
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.fill();
  return sprite;
}

/**
 * One six-armed snowflake crystal, drawn once: each arm has two pairs of side branches and a
 * soft glow. In the site's colour: pale with a coloured glow on dark pages, deep on light ones.
 */
function makeCrystalSprite(onLight: boolean, tint: Rgb): HTMLCanvasElement {
  const size = 64;
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const r = size / 2;
  const arm = r - 6;
  ctx.translate(r, r);
  ctx.strokeStyle = onLight ? rgba(tint, 1) : rgba(mix(tint, WHITE, 0.55), 1);
  ctx.shadowColor = onLight ? "rgba(255,255,255,0.9)" : rgba(tint, 0.95);
  ctx.shadowBlur = 5;
  ctx.lineCap = "round";
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -arm);
    for (const [at, len] of [
      [0.42, 0.3],
      [0.7, 0.22],
    ] as const) {
      const y = -arm * at;
      const d = arm * len;
      ctx.moveTo(0, y);
      ctx.lineTo(-d * 0.8, y - d * 0.65);
      ctx.moveTo(0, y);
      ctx.lineTo(d * 0.8, y - d * 0.65);
    }
    ctx.stroke();
    ctx.rotate(Math.PI / 3);
  }
  ctx.beginPath();
  ctx.fillStyle = ctx.strokeStyle;
  ctx.arc(0, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  return sprite;
}

/** Whether the page behind the snow is light, read from the first opaque background up the tree. */
function pageIsLight(): boolean {
  for (const el of [document.body, document.documentElement]) {
    const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(
      getComputedStyle(el).backgroundColor,
    );
    if (!match || (match[4] !== undefined && Number(match[4]) < 0.5)) continue;
    const [r, g, b] = [match[1], match[2], match[3]].map(Number) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 150;
  }
  return !window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function Snowfall({ density, color }: { density: number; color?: string }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let onLight = pageIsLight();
    let tint = snowTint(onLight, color);
    let sprite = makeFlakeSprite(onLight, tint);
    let crystalSprite = makeCrystalSprite(onLight, tint);
    let dpr = 1;
    let width = 0;
    let height = 0;
    let flakes: Flake[] = [];
    let frame = 0;
    let last = 0;

    const spawn = (anywhere: boolean): Flake => {
      const crystal = Math.random() < CRYSTAL_SHARE;
      // Round flakes: mostly small, a few big. Crystals are bigger, so their arms show.
      const size = crystal ? 6 + Math.random() * 7 : 2 + Math.random() ** 2 * 6;
      return {
        x: Math.random() * width,
        y: anywhere ? Math.random() * height : -size * 2,
        size,
        // px per second; big flakes are nearer, so faster. Crystals drift down more gently.
        fall: crystal ? 22 + size * 3 + Math.random() * 12 : 18 + size * 7 + Math.random() * 14,
        sway: 10 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
        spin: 0.4 + Math.random() * 0.9,
        alpha: crystal ? 0.7 + Math.random() * 0.3 : 0.55 + Math.random() * 0.45,
        crystal,
        angle: Math.random() * Math.PI,
        turn: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.6),
      };
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.round(
        Math.min(35, Math.max(8, (width * height) / 48000)) * Math.min(2, Math.max(0, density)),
      );
      if (flakes.length > target) flakes = flakes.slice(0, target);
      while (flakes.length < target) flakes.push(spawn(true));
    };

    const draw = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.phase += f.spin * dt;
        f.y += f.fall * dt;
        const x = f.x + Math.sin(f.phase) * f.sway;
        if (f.y - f.size > height) Object.assign(f, spawn(false));
        ctx.globalAlpha = f.alpha;
        if (f.crystal) {
          f.angle += f.turn * dt;
          const cos = Math.cos(f.angle) * dpr;
          const sin = Math.sin(f.angle) * dpr;
          ctx.setTransform(cos, sin, -sin, cos, x * dpr, f.y * dpr);
          ctx.drawImage(crystalSprite, -f.size, -f.size, f.size * 2, f.size * 2);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        } else {
          ctx.drawImage(sprite, x - f.size, f.y - f.size, f.size * 2, f.size * 2);
        }
      }
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };

    const start = () => {
      if (frame) return;
      last = 0;
      frame = requestAnimationFrame(draw);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    // The theme can change while the page is open (a theme switch sets a class or data-theme).
    // Light and dark themes have their own brand colours too, so both are read again.
    const onThemeChange = () => {
      const nextLight = pageIsLight();
      const nextTint = snowTint(nextLight, color);
      if (nextLight === onLight && nextTint.join() === tint.join()) return;
      onLight = nextLight;
      tint = nextTint;
      sprite = makeFlakeSprite(onLight, tint);
      crystalSprite = makeCrystalSprite(onLight, tint);
    };
    const observer = new MutationObserver(() => requestAnimationFrame(onThemeChange));
    for (const el of [document.documentElement, document.body]) {
      observer.observe(el, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    }

    resize();
    start();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      observer.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [density, color]);

  return <canvas ref={canvasRef} className="holiday-fx-snow" aria-hidden="true" />;
}

/* ── Santa ─────────────────────────────────────────────────────────────── */

const FLIGHT_SECONDS = 16;
const FIRST_FLIGHT_MS = 3500;
const FLIGHT_EVERY_MS = 40_000;
const GIFT_EVERY_MS = 1300;
/** Where the presents leave the sleigh, as a share of the sleigh box. */
const SACK_AT = { x: 0.1, y: 0.62 };
/** Width over height of the cropped sleigh animation. */
const SLEIGH_ASPECT = 588 / 212;
const GIFT_COLORS = [
  ["#e53935", "#ffd23f"],
  ["#2e9d5b", "#ffffff"],
  ["#3f7bff", "#ffd23f"],
  ["#ff7ad9", "#ffffff"],
  ["#ffd23f", "#c62828"],
] as const;

type Gift = {
  id: number;
  x: number;
  y: number;
  box: string;
  ribbon: string;
  drift: number;
  spin: number;
  fall: number;
  seconds: number;
};

/**
 * Santa's sleigh crosses the screen every so often (the first time a few seconds after the page
 * opens), dropping presents that tumble down and fade out at the bottom.
 */
function SantaFlyby() {
  const [flight, setFlight] = React.useState<number | null>(null);
  const [gifts, setGifts] = React.useState<Gift[]>([]);
  const sleighRef = React.useRef<HTMLDivElement>(null);
  const nextId = React.useRef(1);

  React.useEffect(() => {
    void loadSleighAssets().catch(() => undefined);
    let timer = 0;
    const launch = () => {
      if (!document.hidden) setFlight(nextId.current++);
      timer = window.setTimeout(launch, FLIGHT_EVERY_MS);
    };
    timer = window.setTimeout(launch, FIRST_FLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // While the sleigh is on screen, a present falls from the sack now and then.
  React.useEffect(() => {
    if (flight === null) return;
    const timer = window.setInterval(() => {
      const sleigh = sleighRef.current;
      if (!sleigh || document.hidden) return;
      const rect = sleigh.getBoundingClientRect();
      const x = rect.left + rect.width * SACK_AT.x;
      if (x < 24 || x > window.innerWidth - 24) return;
      const y = rect.top + rect.height * SACK_AT.y;
      const [box, ribbon] = GIFT_COLORS[Math.floor(Math.random() * GIFT_COLORS.length)]!;
      const gift: Gift = {
        id: nextId.current++,
        x,
        y,
        box,
        ribbon,
        drift: (Math.random() - 0.5) * 140,
        spin: (Math.random() - 0.5) * 600,
        fall: window.innerHeight - y + 40,
        seconds: 3.4 + Math.random() * 1.6,
      };
      setGifts((list) => [...list, gift]);
    }, GIFT_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [flight]);

  return (
    <>
      {flight !== null && (
        <div
          key={flight}
          className="holiday-fx-santa"
          aria-hidden="true"
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setFlight(null);
          }}
        >
          <div ref={sleighRef} className="holiday-fx-santa-bob">
            <SleighAnimation />
          </div>
        </div>
      )}
      {gifts.map((gift) => (
        <div
          key={gift.id}
          className="holiday-fx-gift"
          aria-hidden="true"
          style={
            {
              left: gift.x,
              top: gift.y,
              "--drift": `${gift.drift}px`,
              "--fall": `${gift.fall}px`,
              "--spin": `${gift.spin}deg`,
              animationDuration: `${gift.seconds}s`,
            } as React.CSSProperties
          }
          onAnimationEnd={() => setGifts((list) => list.filter((g) => g.id !== gift.id))}
        >
          <GiftBox box={gift.box} ribbon={gift.ribbon} />
        </div>
      ))}
    </>
  );
}

function GiftBox({ box, ribbon }: { box: string; ribbon: string }) {
  return (
    <svg width="24" height="26" viewBox="0 0 24 26" aria-hidden="true">
      <path
        d="M12 8C9 1 3 2 6.5 7.5M12 8c3-7 9-6 5.5-0.5"
        fill="none"
        stroke={ribbon}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <rect x="3.5" y="12" width="17" height="13" rx="1.5" fill={box} />
      <rect x="2" y="7.5" width="20" height="5.5" rx="1.5" fill={box} />
      <rect x="3.5" y="13" width="17" height="1.6" fill="rgba(0,0,0,0.18)" />
      <rect x="10.5" y="7.5" width="3" height="17.5" fill={ribbon} />
    </svg>
  );
}

/**
 * The sleigh itself: "Santa Claus Sleigh Ride" by MJ Mograph on LottieFiles, free under the
 * Lottie Simple License (lottiefiles.com/free-animation/santa-claus-sleigh-ride-i7jdZYVSCd),
 * levelled and cropped to the sleigh. The player and the animation load only when Santa first
 * flies, so pages pay nothing for them out of season. The light player has no expression
 * support, so nothing in the file can run code.
 */
let lottiePlayer: Promise<{ default: LottiePlayer }> | null = null;
const loadLottiePlayer = () => (lottiePlayer ??= import("lottie-web/build/player/lottie_light"));

let sleighAssets: Promise<[{ default: LottiePlayer }, unknown]> | null = null;
function loadSleighAssets() {
  sleighAssets ??= Promise.all([
    loadLottiePlayer(),
    import("../assets/santa-sleigh.json").then((m) => m.default as unknown),
  ]);
  return sleighAssets;
}

function SleighAnimation() {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let cancelled = false;
    let animation: { destroy: () => void } | undefined;
    loadSleighAssets()
      .then(([lottie, data]) => {
        const container = ref.current;
        if (cancelled || !container) return;
        animation = lottie.default.loadAnimation({
          container,
          renderer: "svg",
          loop: true,
          autoplay: true,
          // The player writes into the data it is given, so each flight gets its own copy.
          animationData: structuredClone(data),
          rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
        });
      })
      .catch(() => {
        // No sleigh this time; the presents still fall.
      });
    return () => {
      cancelled = true;
      animation?.destroy();
    };
  }, []);

  return <div ref={ref} className="holiday-fx-sleigh" />;
}

/* ── New Year ──────────────────────────────────────────────────────────── */

const GOLD: Rgb = [255, 206, 84];
const DEEP_GOLD: Rgb = [196, 140, 0];
const GRAVITY = 95; // px/s², on the sparks of a burst
type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: Rgb;
  size: number;
  /** The burst's flash: no streak, it only fades. */
  flash?: boolean;
};
type Glint = { x: number; y: number; size: number; fall: number; phase: number; sway: number };

/** A soft round glow in one colour, drawn once and stamped for every spark. */
function makeGlowSprite(color: Rgb, onLight: boolean): HTMLCanvasElement {
  const size = 32;
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const r = size / 2;
  const glow = ctx.createRadialGradient(r, r, 0, r, r, r);
  glow.addColorStop(0, rgba(onLight ? color : mix(color, WHITE, 0.7), 1));
  glow.addColorStop(0.3, rgba(color, 0.9));
  glow.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  return sprite;
}

/** A four-pointed gold glint for the sparkles that drift down between the fireworks. */
function makeGlintSprite(color: Rgb): HTMLCanvasElement {
  const size = 32;
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const r = size / 2;
  ctx.translate(r, r);
  ctx.fillStyle = rgba(color, 1);
  ctx.shadowColor = rgba(color, 0.9);
  ctx.shadowBlur = 6;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const reach = i % 2 === 0 ? r - 4 : 3;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    ctx.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  ctx.closePath();
  ctx.fill();
  return sprite;
}

/**
 * Fireworks now and then from the bottom of the screen, bursting in the site's colours and gold,
 * with a few gold glints drifting down in between. One canvas; it stops while the tab is hidden.
 */
function Fireworks({ density, color }: { density: number; color?: string }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const amount = Math.min(2, Math.max(0, density));
    let onLight = false;
    let palette: Rgb[] = [];
    let sprites = new Map<string, HTMLCanvasElement>();
    let glintSprite: HTMLCanvasElement = document.createElement("canvas");
    const paint = () => {
      onLight = pageIsLight();
      const tint = snowTint(onLight, color);
      const gold = onLight ? DEEP_GOLD : GOLD;
      palette = onLight
        ? [tint, gold, mix(tint, BLACK, 0.2), mix(tint, gold, 0.5)]
        : [tint, gold, mix(tint, WHITE, 0.45), mix(tint, gold, 0.5)];
      sprites = new Map(palette.map((c) => [c.join(), makeGlowSprite(c, onLight)]));
      glintSprite = makeGlintSprite(gold);
    };
    paint();
    const spriteOf = (c: Rgb) => sprites.get(c.join()) ?? sprites.values().next().value!;

    let dpr = 1;
    let width = 0;
    let height = 0;
    let sparks: Spark[] = [];
    let glints: Glint[] = [];
    let frame = 0;
    let last = 0;
    let nextBurst = 0.6;
    /** Where the last burst opened, so the next one opens somewhere else. */
    let lastX = -1;
    let clock = 0;

    const spawnGlint = (anywhere: boolean): Glint => ({
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : -10,
      size: 3 + Math.random() * 4,
      fall: 12 + Math.random() * 16,
      phase: Math.random() * Math.PI * 2,
      sway: 6 + Math.random() * 14,
    });

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.round(Math.min(16, Math.max(5, (width * height) / 90000)) * amount);
      if (glints.length > target) glints = glints.slice(0, target);
      while (glints.length < target) glints.push(spawnGlint(true));
    };

    /**
     * The top-right corner the decorations take (the 2027 and the hanging lights): the fireworks
     * open just below it.
     */
    const corner = () => {
      let left = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const el of document.querySelectorAll(".holiday-fx-greeting, .holiday-fx-corner")) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0) continue;
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
      }
      if (!Number.isFinite(left)) return { left: width - 300, right: width, bottom: 160 };
      return { left, right, bottom };
    };

    /** A spot just below the corner's decorations, away from the last burst. */
    const spot = () => {
      const area = corner();
      const across = Math.max(80, area.right - area.left);
      const pick = () =>
        Math.min(width - 24, Math.max(24, area.left + across * (0.1 + Math.random() * 0.8)));
      let x = pick();
      for (let tries = 0; tries < 4 && lastX >= 0 && Math.abs(x - lastX) < across * 0.3; tries++) {
        x = pick();
      }
      lastX = x;
      // Small enough to stay in the corner.
      const reach = Math.min(80, Math.max(38, across * 0.2));
      return { x, y: area.bottom + reach * (0.3 + Math.random() * 0.9), reach };
    };

    /** Opens a firework in place: no rocket climbing the page first. */
    const burst = () => {
      const at = spot();
      // Half of them gold (palette[1]): it shows on every site's colours, even a page in the
      // site's own colour, where a burst in that colour would vanish.
      const main =
        Math.random() < 0.5 ? palette[1]! : palette[Math.floor(Math.random() * palette.length)]!;
      const count = Math.round((30 + Math.random() * 16) * Math.max(0.5, amount));
      const second = palette[Math.floor(Math.random() * palette.length)]!;
      // Sparks slowed by the drag travel about 0.9 of their speed: this keeps them within reach.
      const speed = at.reach * (1.0 + Math.random() * 0.25);
      // A short flash where it opens.
      sparks.push({
        x: at.x,
        y: at.y,
        vx: 0,
        vy: 0,
        age: 0,
        life: 0.28,
        color: onLight ? main : mix(main, WHITE, 0.6),
        size: at.reach * 0.4,
        flash: true,
      });
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.2;
        const v = speed * (0.55 + Math.random() * 0.45);
        sparks.push({
          x: at.x,
          y: at.y,
          vx: Math.cos(angle) * v,
          vy: Math.sin(angle) * v,
          age: 0,
          life: 1.1 + Math.random() * 0.8,
          color: Math.random() < 0.7 ? main : second,
          size: 3 + Math.random() * 2.5,
        });
      }
    };

    const stamp = (sprite: HTMLCanvasElement, x: number, y: number, size: number) =>
      ctx.drawImage(sprite, x - size, y - size, size * 2, size * 2);

    const draw = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      clock += dt;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = onLight ? "source-over" : "lighter";

      if (amount > 0 && clock >= nextBurst) {
        burst();
        // Now and then a second one close behind, somewhere else.
        if (Math.random() < 0.3) window.setTimeout(burst, 220 + Math.random() * 260);
        nextBurst = clock + (1.1 + Math.random() * 1.4) / amount;
      }

      const drag = Math.pow(0.32, dt);
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      sparks = sparks.filter((spark) => {
        spark.age += dt;
        if (spark.age >= spark.life) return false;
        spark.vx *= drag;
        spark.vy = spark.vy * drag + GRAVITY * dt;
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        const left = 1 - spark.age / spark.life;
        // The last part of a spark's life flickers as it fades.
        const flicker = left < 0.4 ? 0.55 + Math.random() * 0.45 : 1;
        if (spark.flash) {
          ctx.globalAlpha = left * 0.8;
          stamp(spriteOf(spark.color), spark.x, spark.y, spark.size * (1.2 - left * 0.4));
          return true;
        }
        const alpha = Math.min(1, left * 1.6) * flicker;
        // A streak behind the spark, as long as it is fast.
        ctx.globalAlpha = alpha * 0.55;
        ctx.strokeStyle = rgba(spark.color, 1);
        ctx.beginPath();
        ctx.moveTo(spark.x - spark.vx * 0.09, spark.y - spark.vy * 0.09);
        ctx.lineTo(spark.x, spark.y);
        ctx.stroke();
        ctx.globalAlpha = alpha;
        stamp(spriteOf(spark.color), spark.x, spark.y, spark.size * (0.6 + left * 0.4));
        return true;
      });

      ctx.globalCompositeOperation = "source-over";
      for (const glint of glints) {
        glint.phase += dt * 2.2;
        glint.y += glint.fall * dt;
        if (glint.y > height + 10) Object.assign(glint, spawnGlint(false));
        ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(glint.phase));
        stamp(glintSprite, glint.x + Math.sin(glint.phase * 0.4) * glint.sway, glint.y, glint.size);
      }
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };

    const start = () => {
      if (frame) return;
      last = 0;
      frame = requestAnimationFrame(draw);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    const observer = new MutationObserver(() => requestAnimationFrame(paint));
    for (const el of [document.documentElement, document.body]) {
      observer.observe(el, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    }

    resize();
    start();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      observer.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [density, color]);

  return <canvas ref={canvasRef} className="holiday-fx-snow" aria-hidden="true" />;
}

/** Frames of the greeting: the baubles drop in (0 to 59), then swing for as long as it shows. */
const GREETING_INTRO: [number, number] = [0, 97];
const GREETING_SWING: [number, number] = [59, 97];

type LottieAnimation = ReturnType<LottiePlayer["loadAnimation"]>;

/**
 * Plays a Lottie animation from `load` into a box. `segments` plays the first and then loops the
 * last; `still` shows one frame without moving.
 */
function LottieBox({
  load,
  className,
  segments,
  still = false,
  stillFrame = 0,
}: {
  load: () => Promise<unknown>;
  className: string;
  segments?: [number, number][];
  still?: boolean;
  stillFrame?: number;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    let cancelled = false;
    let animation: LottieAnimation | undefined;
    Promise.all([loadLottiePlayer(), load()])
      .then(([lottie, data]) => {
        const container = ref.current;
        if (cancelled || !container) return;
        animation = lottie.default.loadAnimation({
          container,
          renderer: "svg",
          loop: true,
          autoplay: !still && !segments,
          // The player writes into the data it is given, so each box gets its own copy.
          animationData: structuredClone(data),
          rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
        });
        if (still) animation.goToAndStop(stillFrame, true);
        else if (segments) animation.playSegments(segments, true);
      })
      .catch(() => {
        // Nothing this time; the rest of the decoration still shows.
      });
    return () => {
      cancelled = true;
      animation?.destroy();
    };
  }, [load, segments, still, stillFrame]);
  return <div ref={ref} className={className} aria-hidden="true" />;
}

const loadGreeting = () => import("../assets/new-year-2027.json").then((m) => m.default as unknown);
const loadCornerLights = () =>
  import("../assets/corner-lights.json").then((m) => m.default as unknown);
const loadCornerLightsDark = () =>
  import("../assets/corner-lights-dark.json").then((m) => m.default as unknown);
const GREETING_SEGMENTS = [GREETING_INTRO, GREETING_SWING];

/** Whether the page is light, following theme switches while it is open. */
function usePageIsLight(): boolean {
  const [light, setLight] = React.useState(() => pageIsLight());
  React.useEffect(() => {
    const read = () => setLight(pageIsLight());
    const observer = new MutationObserver(() => requestAnimationFrame(read));
    for (const el of [document.documentElement, document.body]) {
      observer.observe(el, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    }
    return () => observer.disconnect();
  }, []);
  return light;
}

/**
 * Snowflakes and baubles hanging from a top corner: "Christmas Lights" by Mohammad Saiduzzaman
 * Sayed on LottieFiles (Lottie Simple License). On dark pages its black and navy are lightened.
 * Nothing in it takes a click, so the site's buttons under it still work.
 */
function CornerLights({ side, still }: { side: "left" | "right"; still: boolean }) {
  const light = usePageIsLight();
  return (
    <div className="holiday-fx-corner" data-side={side}>
      <LottieBox
        key={light ? "light" : "dark"}
        load={light ? loadCornerLights : loadCornerLightsDark}
        className="holiday-fx-corner-art"
        still={still}
      />
    </div>
  );
}

/**
 * "2027" in four glass baubles that drop in and swing, with "Happy New Year" under them:
 * "Happy New Year 2021" by MD MAMUN on LottieFiles (Lottie Simple License), its 1 bent into a 7
 * (its own small lettering is left out; the page writes the words, sharp at any size).
 * Small, in the top-right corner beside the hanging lights. Closing it keeps it away for the rest
 * of the season in this browser.
 */
function NewYearGreeting({ year, still }: { year: number; still: boolean }) {
  const key = `holiday-new-year-${year}`;
  const [open, setOpen] = React.useState(() => {
    try {
      return window.localStorage.getItem(key) !== "closed";
    } catch {
      return true;
    }
  });
  if (!open) return null;
  const close = () => {
    try {
      window.localStorage.setItem(key, "closed");
    } catch {
      // Storage blocked: closed for this page only.
    }
    setOpen(false);
  };

  return (
    <div className="holiday-fx-greeting" role="img" aria-label={`Happy New Year ${year}`}>
      <div className="holiday-fx-greeting-strings" />
      <LottieBox
        load={loadGreeting}
        className="holiday-fx-greeting-art"
        segments={GREETING_SEGMENTS}
        still={still}
        stillFrame={GREETING_SWING[0]}
      />
      <div className="holiday-fx-greeting-foot">
        <p className="holiday-fx-greeting-text">Happy New Year</p>
        <button
          type="button"
          className="holiday-fx-greeting-close"
          aria-label="Close"
          onClick={close}
        >
          <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}

/* ── Lights ────────────────────────────────────────────────────────────── */

const BULB_COLORS = ["#ff3b3b", "#ffd23f", "#2ecc71", "#3fa9ff", "#ff7ad9"];
const BULB_SPACING = 46;
const BULB_COUNT = 64; // enough for a 2900px-wide screen; the rest is clipped

function HolidayLights({ still }: { still: boolean }) {
  return (
    <div className="holiday-fx-lights" data-still={still ? "" : undefined} aria-hidden="true">
      <svg
        className="holiday-fx-wire"
        width={BULB_COUNT * BULB_SPACING}
        height="14"
        viewBox={`0 0 ${BULB_COUNT * BULB_SPACING} 14`}
        preserveAspectRatio="none"
      >
        <path
          d={Array.from({ length: BULB_COUNT }, (_, i) => {
            const x = i * BULB_SPACING;
            return `${i === 0 ? "M0 2" : ""} Q${x + BULB_SPACING / 2} 14 ${x + BULB_SPACING} 2`;
          }).join(" ")}
          fill="none"
          stroke="#1f3a2b"
          strokeWidth="1.5"
        />
      </svg>
      {Array.from({ length: BULB_COUNT }, (_, i) => (
        <span
          key={i}
          className="holiday-fx-bulb"
          style={
            {
              left: i * BULB_SPACING + BULB_SPACING / 2 - 4,
              "--bulb": BULB_COLORS[i % BULB_COLORS.length],
              "--twinkle-delay": `${((i * 7) % 11) * 0.23}s`,
              "--twinkle-duration": `${1.6 + ((i * 5) % 7) * 0.25}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

function SnowflakeIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2v20M4.93 7l14.14 10M4.93 17L19.07 7" />
      <path d="M9 4l3 3 3-3M9 20l3-3 3 3" />
      <path d="M3.5 10.2l4.1 1.1-1.1 4.1M20.5 13.8l-4.1-1.1 1.1-4.1" />
    </svg>
  );
}

function SparklesIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z" />
      <path d="M18 13l.8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8z" />
      <path d="M18 3v3M16.5 4.5h3" />
    </svg>
  );
}

/* Plain CSS so the decoration works whatever each app's Tailwind setup scans. */
const HOLIDAY_CSS = `
.holiday-fx-snow {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: ${Z_INDEX};
}
.holiday-fx-lights {
  position: fixed;
  top: env(safe-area-inset-top, 0px);
  left: 0;
  right: 0;
  height: 26px;
  overflow: hidden;
  pointer-events: none;
  z-index: ${Z_INDEX};
}
.holiday-fx-wire {
  position: absolute;
  top: 0;
  left: 0;
}
/* A dim bulb, with its lit copy (::after) fading in and out over it. Only opacity animates, which
   the graphics chip does on its own: animating the glow or brightness repaints every bulb on
   every frame (measured: a 144 Hz screen fell to about 100 frames a second). */
.holiday-fx-bulb {
  position: absolute;
  top: 9px;
  width: 8px;
  height: 12px;
  border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%;
  background: color-mix(in srgb, var(--bulb) 35%, transparent);
}
.holiday-fx-bulb::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: color-mix(in srgb, var(--bulb) 88%, white);
  box-shadow: 0 0 6px 1px var(--bulb), 0 0 14px 2px color-mix(in srgb, var(--bulb) 45%, transparent);
  animation: holiday-fx-twinkle var(--twinkle-duration, 2s) ease-in-out var(--twinkle-delay, 0s)
    infinite alternate;
}
.holiday-fx-bulb::before {
  content: "";
  position: absolute;
  top: -3px;
  left: 2px;
  width: 4px;
  height: 4px;
  border-radius: 1px;
  background: #3b4a40;
}
.holiday-fx-lights[data-still] .holiday-fx-bulb::after {
  animation: none;
}
@keyframes holiday-fx-twinkle {
  0%, 35% { opacity: 1; }
  100% { opacity: 0; }
}
/* Santa rides along the string of lights, in front of it. */
.holiday-fx-santa {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) - 8px);
  left: 0;
  width: 260px;
  pointer-events: none;
  z-index: ${Z_INDEX + 1};
  animation: holiday-fx-fly ${FLIGHT_SECONDS}s linear forwards;
  will-change: transform;
}
@keyframes holiday-fx-fly {
  from { transform: translateX(-100%); }
  to { transform: translateX(100vw); }
}
.holiday-fx-santa-bob {
  animation: holiday-fx-bob 0.9s ease-in-out infinite alternate;
}
@keyframes holiday-fx-bob {
  from { transform: translateY(-2px); }
  to { transform: translateY(3px); }
}
.holiday-fx-sleigh {
  width: 100%;
  aspect-ratio: ${SLEIGH_ASPECT};
  filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.3));
}
.holiday-fx-gift {
  position: fixed;
  width: 24px;
  pointer-events: none;
  z-index: ${Z_INDEX};
  filter: drop-shadow(0 3px 4px rgba(0, 0, 0, 0.3));
  animation-name: holiday-fx-gift-fall;
  animation-timing-function: cubic-bezier(0.45, 0, 0.85, 0.6);
  animation-fill-mode: forwards;
}
@keyframes holiday-fx-gift-fall {
  0% { transform: translate(-50%, 0) rotate(0deg); opacity: 0; }
  6% { opacity: 1; }
  85% { opacity: 1; }
  100% { transform: translate(calc(-50% + var(--drift)), var(--fall)) rotate(var(--spin)); opacity: 0; }
}
/* The New Year greeting: the 2027 baubles, small, in the top-right corner beside the lights. */
.holiday-fx-greeting {
  position: fixed;
  /* pulled up a little: the strings are cut shorter, the baubles sit higher */
  top: calc(env(safe-area-inset-top, 0px) + var(--holiday-fx-corner-top, 0px) - 22px);
  right: 12px;
  width: 170px;
  pointer-events: none;
  z-index: ${Z_INDEX + 1};
  animation: holiday-fx-greeting-in 0.5s ease-out both;
}
/* Longer strings where the baubles need to hang lower (phones, below the header's buttons):
   the four strings' tops, at their places across the animation, run up to the top. */
.holiday-fx-greeting-strings {
  height: var(--holiday-fx-greeting-drop, 0px);
  margin-bottom: -2px;
  background:
    linear-gradient(#e9c46a, #e9c46a) 13.76% 0 / 1.2px 100% no-repeat,
    linear-gradient(#e9c46a, #e9c46a) 37.79% 0 / 1.2px 100% no-repeat,
    linear-gradient(#e9c46a, #e9c46a) 62.35% 0 / 1.2px 100% no-repeat,
    linear-gradient(#e9c46a, #e9c46a) 86.63% 0 / 1.2px 100% no-repeat;
}
.holiday-fx-greeting-art {
  width: 100%;
  aspect-ratio: 1032 / 596;
  filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.22));
}
.holiday-fx-greeting-foot {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  margin-top: 1px;
}
.holiday-fx-greeting-text {
  margin: 0;
  padding: 2px 8px 3px;
  border-radius: 999px;
  background: rgba(14, 14, 20, 0.62);
  text-align: center;
  font: 800 11px/1.1 system-ui, -apple-system, "Segoe UI", sans-serif;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  white-space: nowrap;
  color: #ffce54;
}
.holiday-fx-greeting-close {
  flex: none;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 999px;
  background: rgba(14, 14, 20, 0.7);
  color: rgba(255, 255, 255, 0.9);
  cursor: pointer;
  pointer-events: auto;
}
.holiday-fx-greeting-close:hover {
  background: rgba(14, 14, 20, 0.9);
  color: #fff;
}
.holiday-fx-greeting-close:focus-visible {
  outline: 2px solid #ffce54;
  outline-offset: 2px;
}
@keyframes holiday-fx-greeting-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
/* Snowflakes and baubles hanging from a top corner, over nothing that needs a click. */
.holiday-fx-corner {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + var(--holiday-fx-corner-top, 0px));
  width: 150px;
  pointer-events: none;
  z-index: ${Z_INDEX};
}
.holiday-fx-corner[data-side="right"] { right: 0; }
.holiday-fx-corner[data-side="left"] { left: 0; transform: scaleX(-1); }
.holiday-fx-corner-art {
  width: 100%;
  aspect-ratio: 574 / 804;
}
@media (prefers-reduced-motion: reduce) {
  .holiday-fx-greeting { animation: none; }
}
@media (max-width: 639px) {
  .holiday-fx-santa { width: 150px; animation-duration: 11s; }
  /* phones: hung from the very top of the screen */
  .holiday-fx-corner { width: 72px; top: env(safe-area-inset-top, 0px); }
  .holiday-fx-greeting-text { font-size: 9px; padding: 2px 6px; }
  .holiday-fx-greeting { width: 128px; right: 6px; top: env(safe-area-inset-top, 0px); --holiday-fx-greeting-drop: 30px; }
  .holiday-fx-gift { width: 20px; }
}
`;
