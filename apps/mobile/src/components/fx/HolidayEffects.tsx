import {
  BlendMode,
  BlurStyle,
  Canvas,
  Group,
  PaintStyle,
  Picture,
  Rect,
  Skia,
  Skottie,
  StrokeCap,
  createPicture,
  useClock,
  type SkCanvas,
  type SkPaint,
  type SkPicture,
} from "@shopify/react-native-skia";
import { usePathname } from "expo-router";
import { X } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import {
  Easing,
  runOnJS,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "~/components/ui/Text";
import { useAmbientMotion } from "~/lib/motion";
import {
  newYearGreetingYear,
  useHolidayPreference,
  useSeasonalTheme,
  useSeasonalThemesQuery,
} from "~/lib/seasonal";
import { useResolvedTheme } from "~/theme/theme";
import { palettes, type Rgb } from "~/theme/tokens";

/**
 * ── Holiday effects ────────────────────────────────────────────────────────
 *
 * The web's holiday decoration (`packages/ui/src/components/holiday-effects.tsx`), drawn
 * natively over the whole app as a Wadzzo super admin sets it (lib/seasonal):
 *
 * - Christmas: snow (soft flakes and six-armed crystals) in the app's green, a string of
 *   twinkling lights under the status bar, and Santa's sleigh (the same Lottie animation as the
 *   web, played by Skia's Skottie) riding along the lights every 40 s, dropping presents.
 * - Happy New Year: "2027" in four swinging glass baubles (a Lottie, like the web's) small in the
 *   top-right corner beside hanging snowflakes and baubles, "Happy New Year" under it (the fan can
 *   close it), fireworks in the app's green and gold bursting around it, and gold glints.
 *
 * Nothing takes a touch except the greeting's close button. Hidden in the camera screens (AR,
 * scan, murals) and while the boot sequence plays; the map, reduced motion and Low Power Mode keep
 * only still lights or the greeting. Physics runs on the UI thread and paints one Skia picture a frame, like Confetti.
 */

/** Screens where the camera is the point: no decoration over them. */
const HIDDEN_ON = ["/ar", "/scan", "/murals"];
/** The map is busy enough: the decoration is there but holds still. */
const STILL_ON = ["/map"];

export function HolidayEffects({ paused = false }: { paused?: boolean }) {
  const theme = useSeasonalTheme();
  const enabled = useHolidayPreference((s) => s.enabled);
  const pathname = usePathname();
  const reduced = useReducedMotion();
  const motion = useAmbientMotion();
  if (paused || !enabled || !theme) return null;
  if (HIDDEN_ON.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return null;
  const still = reduced || !motion || STILL_ON.includes(pathname);
  // The key starts a fresh one when it goes from still to moving: a still one runs nothing at all.
  return theme === "newYear" ? (
    <NewYear key={String(still)} reduced={still} />
  ) : (
    <Christmas key={String(still)} reduced={still} />
  );
}

/** Frees a frame's drawing tools at once: left to the garbage collector they pile up, 1 MB counted for each recorder. */
function finishFrame(rec: ReturnType<typeof Skia.PictureRecorder>, frames: SkPicture[]) {
  "worklet";
  const next = rec.finishRecordingAsPicture();
  rec.dispose();
  frames.push(next);
  // The last two may still be on their way to the screen.
  if (frames.length > 3) frames.shift()!.dispose();
  return next;
}

/* ── Colours ────────────────────────────────────────────────────────────── */

type Tone = { onLight: boolean; brand: Rgb; soft: Rgb; gold: Rgb };

const mixRgb = (from: Rgb, to: Rgb, t: number): Rgb =>
  [0, 1, 2].map((i) => Math.round(from[i]! + (to[i]! - from[i]!) * t)) as unknown as Rgb;

function useTone(): Tone {
  const theme = useResolvedTheme();
  return useMemo(() => {
    const brand = palettes[theme]["ar-green"];
    const onLight = theme === "light";
    return {
      onLight,
      brand,
      // the flakes' body: pale on dark screens, the green itself on light ones
      soft: onLight ? brand : mixRgb(brand, [255, 255, 255], 0.7),
      gold: onLight ? [196, 140, 0] : [255, 206, 84],
    };
  }, [theme]);
}

const EMPTY = createPicture(() => undefined);

/* ── Christmas ──────────────────────────────────────────────────────────── */

const BULB_COLORS: Rgb[] = [
  [255, 59, 59],
  [255, 210, 63],
  [46, 204, 113],
  [63, 169, 255],
  [255, 122, 217],
];
const BULB_SPACING = 46;

const FLIGHT_MS = 11_000;
const FIRST_FLIGHT_MS = 3500;
const FLIGHT_EVERY_MS = 40_000;
const GIFT_EVERY_S = 1.3;
const SANTA_WIDTH = 150;
const SACK_AT = { x: 0.1, y: 0.62 };
const GIFT_COLORS: [Rgb, Rgb][] = [
  [
    [229, 57, 53],
    [255, 210, 63],
  ],
  [
    [46, 157, 91],
    [255, 255, 255],
  ],
  [
    [63, 123, 255],
    [255, 210, 63],
  ],
  [
    [255, 122, 217],
    [255, 255, 255],
  ],
  [
    [255, 210, 63],
    [198, 40, 40],
  ],
];

type Flake = {
  x: number;
  y: number;
  size: number;
  fall: number;
  sway: number;
  phase: number;
  spin: number;
  alpha: number;
  crystal: boolean;
  angle: number;
  turn: number;
};
type Gift = {
  x: number;
  y: number;
  vy: number;
  drift: number;
  angle: number;
  spin: number;
  age: number;
  box: number;
};
/** Drawing tools made once on the UI thread and kept: new paints and blurs every frame cost heat. */
type Kit = {
  flake: SkPaint;
  lights: Lights;
  crystal: SkPaint;
  crystalPath: ReturnType<typeof crystalPath>;
  gift: SkPaint;
  /** Blurred flakes, by size (to a tenth of a point). */
  blurs: Record<number, ReturnType<typeof Skia.MaskFilter.MakeBlur>>;
};
type Sim = { flakes: Flake[]; gifts: Gift[]; time: number; nextGift: number; wait: number; kit: Kit | null; frames: SkPicture[] };
/** The decoration is drawn at most this often (the screen itself may run at 60 or 120 Hz). */
const FRAME_S = 1 / 20;

// Lazily loaded so nothing is parsed outside the season.
let sleigh: ReturnType<typeof Skia.Skottie.Make> | null = null;
function sleighAnimation() {
  if (!sleigh) {
    // "Santa Claus Sleigh Ride" by MJ Mograph (LottieFiles, Lottie Simple License), cropped.
    const json: unknown = require("../../../assets/santa-sleigh.json");
    sleigh = Skia.Skottie.Make(JSON.stringify(json));
  }
  return sleigh;
}

function Christmas({ reduced }: { reduced: boolean }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tone = useTone();
  const picture = useSharedValue<SkPicture>(EMPTY);
  const sim = useSharedValue<Sim>({ flakes: [], gifts: [], time: 0, nextGift: 0, wait: 0, kit: null, frames: [] });
  const santaX = useSharedValue(-SANTA_WIDTH * 2);
  const flying = useSharedValue(false);
  const [flight, setFlight] = useState(0);

  const animation = useMemo(() => (reduced ? null : sleighAnimation()), [reduced]);
  const santaSize = animation?.size() ?? { width: 588, height: 212 };
  const scale = SANTA_WIDTH / santaSize.width;
  const santaHeight = santaSize.height * scale;
  const santaTop = insets.top - 6;
  const lightsTop = insets.top;

  // Santa crosses every 40 s; the first time a few seconds after the app opens.
  useEffect(() => {
    if (!animation) return;
    const fly = () => {
      setFlight((n) => n + 1);
      flying.value = true;
      santaX.value = -SANTA_WIDTH;
      santaX.value = withTiming(width, { duration: FLIGHT_MS, easing: Easing.linear }, (done) => {
        flying.value = false;
        if (done) runOnJS(setFlight)(0);
      });
    };
    const first = setTimeout(fly, FIRST_FLIGHT_MS);
    const every = setInterval(fly, FLIGHT_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [animation, width, flying, santaX]);

  /** Reduced: the lights once, and nothing running. */
  const lights = useMemo(
    () => (reduced ? createPicture((canvas) => drawLights(canvas, makeLights(), width, lightsTop, 0, true)) : null),
    [reduced, width, lightsTop],
  );

  const brand = tone.brand;
  const soft = tone.soft;
  const onLight = tone.onLight;

  useFrameCallback((info) => {
    "worklet";
    const state = sim.value;
    // 20 frames a second is enough for slow snow and twinkling, and a fraction of the work at 120 Hz.
    state.wait += (info.timeSincePreviousFrame ?? 16) / 1000;
    if (state.time > 0 && state.wait < FRAME_S) return;
    const dt = Math.min(0.1, state.wait);
    state.wait = 0;
    state.time += dt;
    if (!state.kit) {
      const crystal = Skia.Paint();
      crystal.setAntiAlias(true);
      crystal.setStyle(PaintStyle.Stroke);
      crystal.setStrokeCap(StrokeCap.Round);
      const flake = Skia.Paint();
      flake.setAntiAlias(true);
      const gift = Skia.Paint();
      gift.setAntiAlias(true);
      state.kit = { flake, lights: makeLights(), crystal, crystalPath: crystalPath(), gift, blurs: {} };
    }
    const kit = state.kit;

    if (state.flakes.length === 0) {
      const count = Math.round(Math.min(12, Math.max(6, (width * height) / 60000)));
      for (let i = 0; i < count; i++) state.flakes.push(spawnFlake(width, height, true));
    }

    const rec = Skia.PictureRecorder();
    const canvas = rec.beginRecording(Skia.XYWHRect(0, 0, width, height));

    drawLights(canvas, kit.lights, width, lightsTop, state.time, false);

    // Snow
    const flakePaint = kit.flake;
    const crystalPaint = kit.crystal;
    // The colour follows the theme (light / dark), so it is set each frame on the kept paint.
    crystalPaint.setColor(Skia.Color(`rgb(${soft[0]}, ${soft[1]}, ${soft[2]})`));
    const crystal = kit.crystalPath;
    for (const f of state.flakes) {
      f.phase += f.spin * dt;
      f.y += f.fall * dt;
      if (f.y - f.size > height) Object.assign(f, spawnFlake(width, height, false));
      const x = f.x + Math.sin(f.phase) * f.sway;
      if (f.crystal) {
        f.angle += f.turn * dt;
        crystalPaint.setAlphaf(f.alpha);
        crystalPaint.setStrokeWidth(3.2 / (f.size / 10));
        canvas.save();
        canvas.translate(x, f.y);
        canvas.rotate((f.angle * 180) / Math.PI, 0, 0);
        canvas.scale(f.size / 10, f.size / 10);
        canvas.drawPath(crystal, crystalPaint);
        canvas.restore();
      } else {
        const key = Math.round(f.size * 10);
        kit.blurs[key] ??= Skia.MaskFilter.MakeBlur(BlurStyle.Normal, key * 0.045, true);
        flakePaint.setMaskFilter(kit.blurs[key]!);
        flakePaint.setColor(
          Skia.Color(
            onLight
              ? `rgba(${brand[0]}, ${brand[1]}, ${brand[2]}, ${f.alpha})`
              : `rgba(${soft[0]}, ${soft[1]}, ${soft[2]}, ${f.alpha})`,
          ),
        );
        canvas.drawCircle(x, f.y, f.size, flakePaint);
      }
    }

    // Presents from the sack while Santa is on screen
    if (flying.value && state.time >= state.nextGift) {
      state.nextGift = state.time + GIFT_EVERY_S;
      const gx = santaX.value + SANTA_WIDTH * SACK_AT.x;
      if (gx > 20 && gx < width - 20) {
        state.gifts.push({
          x: gx,
          y: santaTop + santaHeight * SACK_AT.y,
          vy: 20,
          drift: (Math.random() - 0.5) * 40,
          angle: 0,
          spin: (Math.random() - 0.5) * 3,
          age: 0,
          box: Math.floor(Math.random() * GIFT_COLORS.length),
        });
      }
    }
    const giftPaint = kit.gift;
    state.gifts = state.gifts.filter((g) => {
      g.age += dt;
      g.vy += 160 * dt;
      g.y += g.vy * dt;
      g.x += g.drift * dt;
      g.angle += g.spin * dt;
      if (g.y > height + 30) return false;
      const fade = Math.min(1, g.age * 4, (height + 30 - g.y) / 120);
      drawGift(canvas, giftPaint, g, fade);
      return true;
    });

    picture.value = finishFrame(rec, state.frames);
  }, !reduced);

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.layer]}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={lights ?? picture} />
        {animation && flight > 0 && (
          <Santa animation={animation} x={santaX} top={santaTop} scale={scale} />
        )}
      </Canvas>
    </View>
  );
}

/** The sleigh with its own animation, looping. Only there while it flies, so its clock is too. */
function Santa({
  animation,
  x,
  top,
  scale,
}: {
  animation: ReturnType<typeof sleighAnimation>;
  x: SharedValue<number>;
  top: number;
  scale: number;
}) {
  const fps = animation.fps();
  const frames = Math.max(1, Math.round(animation.duration() * fps));
  const clock = useClock();
  const frame = useDerivedValue(() => Math.floor((clock.value / 1000) * fps) % frames);
  const transform = useDerivedValue(() => [{ translateX: x.value }, { translateY: top }, { scale }]);
  return (
    <Group transform={transform}>
      <Skottie animation={animation} frame={frame} />
    </Group>
  );
}

function spawnFlake(width: number, height: number, anywhere: boolean): Flake {
  "worklet";
  const crystal = Math.random() < 0.5;
  const size = crystal ? 6 + Math.random() * 6 : 1.5 + Math.random() * Math.random() * 3.5;
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -size * 2,
    size,
    fall: crystal ? 22 + size * 3 + Math.random() * 12 : 18 + size * 9 + Math.random() * 14,
    sway: 8 + Math.random() * 18,
    phase: Math.random() * Math.PI * 2,
    spin: 0.4 + Math.random() * 0.9,
    alpha: crystal ? 0.7 + Math.random() * 0.3 : 0.55 + Math.random() * 0.45,
    crystal,
    angle: Math.random() * Math.PI,
    turn: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.6),
  };
}

/** A six-armed crystal 20 units across, each arm with two pairs of side branches. */
function crystalPath() {
  "worklet";
  const path = Skia.Path.Make();
  const arm = 10;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // a point `along` the arm and `side` across it
    const at = (along: number, side: number): [number, number] => [
      cos * along - sin * side,
      sin * along + cos * side,
    ];
    path.moveTo(0, 0);
    path.lineTo(...at(arm, 0));
    for (const [where, len] of [
      [0.42, 0.3],
      [0.7, 0.22],
    ] as const) {
      const base = at(arm * where, 0);
      const d = arm * len;
      path.moveTo(base[0], base[1]);
      path.lineTo(...at(arm * where + d * 0.65, -d * 0.8));
      path.moveTo(base[0], base[1]);
      path.lineTo(...at(arm * where + d * 0.65, d * 0.8));
    }
  }
  return path;
}

/** The string of lights' paints, kept between frames. */
type Lights = Record<"wire" | "glow" | "bulb" | "cap", SkPaint>;
function makeLights(): Lights {
  "worklet";
  const wire = Skia.Paint();
  wire.setAntiAlias(true);
  wire.setStyle(PaintStyle.Stroke);
  wire.setStrokeWidth(1.5);
  wire.setColor(Skia.Color("#1f3a2b"));
  const glow = Skia.Paint();
  glow.setAntiAlias(true);
  glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 5, true));
  const bulb = Skia.Paint();
  bulb.setAntiAlias(true);
  const cap = Skia.Paint();
  cap.setColor(Skia.Color("#3b4a40"));
  return { wire, glow, bulb, cap };
}

function drawLights(
  canvas: SkCanvas,
  { wire, glow, bulb, cap }: Lights,
  width: number,
  top: number,
  time: number,
  still: boolean,
) {
  "worklet";
  const count = Math.ceil(width / BULB_SPACING) + 1;
  const line = Skia.Path.Make();
  line.moveTo(0, top + 2);
  for (let i = 0; i < count; i++) {
    const x = i * BULB_SPACING;
    line.quadTo(x + BULB_SPACING / 2, top + 14, x + BULB_SPACING, top + 2);
  }
  canvas.drawPath(line, wire);
  line.dispose();
  for (let i = 0; i < count; i++) {
    const x = i * BULB_SPACING + BULB_SPACING / 2;
    const y = top + 15;
    const [r, g, b] = BULB_COLORS[i % BULB_COLORS.length]!;
    // Each bulb breathes on its own rhythm, like the web's staggered twinkle.
    const period = 1.6 + ((i * 5) % 7) * 0.25;
    const wave = still
      ? 1
      : 0.5 + 0.5 * Math.cos(((time + ((i * 7) % 11) * 0.23) / period) * Math.PI);
    const on = 0.35 + 0.65 * wave;
    glow.setColor(Skia.Color(`rgba(${r}, ${g}, ${b}, ${0.6 * wave})`));
    canvas.drawCircle(x, y, 7, glow);
    bulb.setColor(Skia.Color(`rgba(${r}, ${g}, ${b}, ${on})`));
    canvas.drawOval(Skia.XYWHRect(x - 4, y - 6, 8, 12), bulb);
    canvas.drawRect(Skia.XYWHRect(x - 2, y - 9, 4, 4), cap);
  }
}

function drawGift(canvas: SkCanvas, paint: SkPaint, g: Gift, alpha: number) {
  "worklet";
  const [box, ribbon] = GIFT_COLORS[g.box]!;
  const color = (c: Rgb) => Skia.Color(`rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`);
  canvas.save();
  canvas.translate(g.x, g.y);
  canvas.rotate((g.angle * 180) / Math.PI, 0, 0);
  paint.setStyle(PaintStyle.Fill);
  paint.setColor(color(box));
  canvas.drawRect(Skia.XYWHRect(-8, -3, 16, 12), paint); // box
  canvas.drawRect(Skia.XYWHRect(-9.5, -7.5, 19, 5), paint); // lid
  paint.setColor(color(ribbon));
  canvas.drawRect(Skia.XYWHRect(-1.5, -7.5, 3, 16.5), paint); // ribbon
  paint.setStyle(PaintStyle.Stroke);
  paint.setStrokeWidth(2);
  canvas.drawOval(Skia.XYWHRect(-7, -12, 7, 5), paint); // bow
  canvas.drawOval(Skia.XYWHRect(0, -12, 7, 5), paint);
  canvas.restore();
}

/* ── New Year ───────────────────────────────────────────────────────────── */

const GRAVITY = 95;
/* The corner, as on the web's phone layout: hung from the very top, just under the status bar, on the right. */
const LIGHTS_W = 72;
const GREET_W = 128;
const GREET_RIGHT = 6;
/** Extra string above the 2027, so its baubles hang below the header's buttons. */
const GREET_DROP = 30;
/** Where the four strings meet the top of the animation, across its width. */
const STRING_XS = [0.1376, 0.3779, 0.6235, 0.8663];
const GREET_ASPECT = 596 / 1032;
const LIGHTS_ASPECT = 804 / 574;
/** The "Happy New Year" row under the 2027. */
const CAPTION_H = 22;
/** How far a burst's sparks reach: small, so they stay in the corner. */
const BURST_REACH = 40;
/** Frames of the 2027 baubles: they drop in (0 to 59), then swing (59 to 97) for good. */
const GREET_INTRO_END = 97;
const GREET_SWING_START = 59;

// Lazily parsed, so nothing is loaded outside the season.
let greetingAnim: ReturnType<typeof Skia.Skottie.Make> | null = null;
const lightsAnim: Partial<Record<"light" | "dark", ReturnType<typeof Skia.Skottie.Make>>> = {};
function newYearAnimations(onLight: boolean) {
  // "Happy New Year 2021" by MD MAMUN (LottieFiles, Lottie Simple License), its 1 bent into a 7.
  greetingAnim ??= Skia.Skottie.Make(JSON.stringify(require("../../../assets/new-year-2027.json")));
  // "Christmas Lights" by Mohammad Saiduzzaman Sayed (LottieFiles, Lottie Simple License).
  const key = onLight ? "light" : "dark";
  lightsAnim[key] ??= Skia.Skottie.Make(
    JSON.stringify(
      onLight
        ? require("../../../assets/corner-lights.json")
        : require("../../../assets/corner-lights-dark.json"),
    ),
  );
  return { greeting: greetingAnim, lights: lightsAnim[key] };
}

type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: Rgb;
  size: number;
  flash: boolean;
};
type Glint = { x: number; y: number; size: number; fall: number; phase: number; sway: number };
type Show = {
  /** Seconds since the last drawn frame (drawn at most 20 times a second, like the snow). */
  wait?: number;
  sparks: Spark[];
  glints: Glint[];
  time: number;
  nextBurst: number;
  /** Where the last burst opened, so the next one opens somewhere else. */
  lastX: number;
  frames: SkPicture[];
  kit: { glow: SkPaint; streak: SkPaint; glint: SkPaint; blurs: Kit["blurs"]; star: ReturnType<typeof glintPath> } | null;
};

function NewYear({ reduced }: { reduced: boolean }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tone = useTone();
  const picture = useSharedValue<SkPicture>(EMPTY);
  const show = useSharedValue<Show>({
    sparks: [],
    glints: [],
    time: 0,
    nextBurst: 0.6,
    lastX: -1,
    frames: [],
    kit: null,
  });
  /** Seconds the show has run: moves on once a drawn frame, for the hanging decorations too. */
  const time = useSharedValue(0);

  const { data } = useSeasonalThemesQuery();
  const year = data
    ? newYearGreetingYear(data)
    : new Date().getFullYear() + (new Date().getMonth() === 0 ? 0 : 1);
  const closed = useHolidayPreference((s) => s.closedGreetings.includes(year));
  const closeGreeting = useHolidayPreference((s) => s.closeGreeting);

  const top = insets.top;
  const greetH = GREET_W * GREET_ASPECT;
  const greetX = width - GREET_RIGHT - GREET_W;
  // The corner the decorations take; the fireworks open just below it.
  const areaLeft = closed ? width - LIGHTS_W : greetX;
  const areaBottom = Math.max(
    top + LIGHTS_W * LIGHTS_ASPECT,
    closed ? 0 : top + GREET_DROP + greetH + CAPTION_H,
  );

  const anims = useMemo(() => newYearAnimations(tone.onLight), [tone.onLight]);
  const greetFps = anims.greeting.fps();
  const greetFrame = useDerivedValue(() => {
    if (reduced) return GREET_SWING_START;
    const f = time.value * greetFps;
    return f < GREET_INTRO_END
      ? f
      : GREET_SWING_START + ((f - GREET_SWING_START) % (GREET_INTRO_END - GREET_SWING_START));
  });
  const lightsFps = anims.lights.fps();
  const lightsFrames = Math.max(1, Math.round(anims.lights.duration() * lightsFps));
  const lightsFrame = useDerivedValue(() =>
    reduced ? 0 : (time.value * lightsFps) % lightsFrames,
  );
  const greetSize = anims.greeting.size();
  const lightsSize = anims.lights.size();

  const palette: Rgb[] = tone.onLight
    ? [
        tone.brand,
        tone.gold,
        mixRgb(tone.brand, [0, 0, 0], 0.2),
        mixRgb(tone.brand, tone.gold, 0.5),
      ]
    : [
        tone.brand,
        tone.gold,
        mixRgb(tone.brand, [255, 255, 255], 0.45),
        mixRgb(tone.brand, tone.gold, 0.5),
      ];
  const gold = tone.gold;
  const onLight = tone.onLight;

  useFrameCallback((info) => {
    "worklet";
    const state = show.value;
    state.wait = (state.wait ?? 0) + (info.timeSincePreviousFrame ?? 16) / 1000;
    if (state.time > 0 && state.wait < FRAME_S) return;
    const dt = Math.min(0.1, state.wait);
    state.wait = 0;
    state.time += dt;
    time.value = state.time;

    if (state.glints.length === 0) {
      const count = Math.round(Math.min(6, Math.max(4, (width * height) / 90000)));
      for (let i = 0; i < count; i++) state.glints.push(spawnGlint(width, height, true));
    }

    // Fireworks open in place, small, just below the top-right corner's decorations (the 2027
    // and the hanging lights), away from the last one. Now and then two at once.
    const bursts: { x: number; y: number; color: Rgb }[] = [];
    if (state.time >= state.nextBurst) {
      const count = Math.random() < 0.15 ? 2 : 1;
      const across = width - areaLeft;
      for (let i = 0; i < count; i++) {
        const pick = () =>
          Math.min(width - 20, Math.max(20, areaLeft + across * (0.1 + Math.random() * 0.8)));
        let x = pick();
        for (
          let t = 0;
          t < 4 && state.lastX >= 0 && Math.abs(x - state.lastX) < across * 0.3;
          t++
        ) {
          x = pick();
        }
        state.lastX = x;
        bursts.push({
          x,
          y: areaBottom + BURST_REACH * (0.3 + Math.random() * 0.9),
          // Half of them gold (palette[1]): it shows on any background.
          color:
            Math.random() < 0.5
              ? palette[1]!
              : palette[Math.floor(Math.random() * palette.length)]!,
        });
      }
      state.nextBurst = state.time + 1.1 + Math.random() * 1.4;
    }

    const rec = Skia.PictureRecorder();
    const canvas = rec.beginRecording(Skia.XYWHRect(0, 0, width, height));
    if (!state.kit) {
      const glow = Skia.Paint();
      glow.setAntiAlias(true);
      const streak = Skia.Paint();
      streak.setAntiAlias(true);
      streak.setStyle(PaintStyle.Stroke);
      streak.setStrokeCap(StrokeCap.Round);
      streak.setStrokeWidth(1.6);
      const glint = Skia.Paint();
      glint.setAntiAlias(true);
      state.kit = { glow, streak, glint, blurs: {}, star: glintPath(1) };
    }
    const { glow, streak, glint: glintPaint, blurs, star } = state.kit;
    // Sparks add up to white where they cross.
    glow.setBlendMode(onLight ? BlendMode.SrcOver : BlendMode.Plus);
    const blur = (size: number) => {
      const key = Math.round(size * 5);
      return (blurs[key] ??= Skia.MaskFilter.MakeBlur(BlurStyle.Normal, key / 5, true));
    };
    const rgba = (c: Rgb, a: number) => Skia.Color(`rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`);

    for (const r of bursts) {
      state.sparks.push({
        x: r.x,
        y: r.y,
        vx: 0,
        vy: 0,
        age: 0,
        life: 0.28,
        color: r.color,
        size: BURST_REACH * 0.4,
        flash: true,
      });
      const count = 16 + Math.floor(Math.random() * 8);
      const second = palette[Math.floor(Math.random() * palette.length)]!;
      // Sparks slowed by the drag travel about 0.9 of their speed.
      const speed = BURST_REACH * (1.0 + Math.random() * 0.25);
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.2;
        const v = speed * (0.55 + Math.random() * 0.45);
        state.sparks.push({
          x: r.x,
          y: r.y,
          vx: Math.cos(angle) * v,
          vy: Math.sin(angle) * v,
          age: 0,
          life: 1.1 + Math.random() * 0.8,
          color: Math.random() < 0.7 ? r.color : second,
          size: 2 + Math.random() * 1.5,
          flash: false,
        });
      }
    }

    const drag = Math.pow(0.32, dt);
    state.sparks = state.sparks.filter((s) => {
      s.age += dt;
      if (s.age >= s.life) return false;
      const left = 1 - s.age / s.life;
      if (s.flash) {
        glow.setMaskFilter(blur(s.size * 0.5));
        glow.setColor(rgba(onLight ? s.color : mixRgbW(s.color, 0.6), left * 0.8));
        canvas.drawCircle(s.x, s.y, s.size * (0.8 - left * 0.3), glow);
        return true;
      }
      s.vx *= drag;
      s.vy = s.vy * drag + GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const flicker = left < 0.4 ? 0.55 + Math.random() * 0.45 : 1;
      const alpha = Math.min(1, left * 1.6) * flicker;
      streak.setColor(rgba(s.color, alpha * 0.55));
      canvas.drawLine(s.x - s.vx * 0.09, s.y - s.vy * 0.09, s.x, s.y, streak);
      glow.setMaskFilter(blur(s.size * 0.6));
      glow.setColor(rgba(s.color, alpha));
      canvas.drawCircle(s.x, s.y, s.size * (0.6 + left * 0.4), glow);
      return true;
    });

    for (const g of state.glints) {
      g.phase += dt * 2.2;
      g.y += g.fall * dt;
      if (g.y > height + 10) Object.assign(g, spawnGlint(width, height, false));
      glintPaint.setColor(rgba(gold, 0.35 + 0.65 * Math.abs(Math.sin(g.phase))));
      canvas.save();
      canvas.translate(g.x + Math.sin(g.phase * 0.4) * g.sway, g.y);
      canvas.scale(g.size, g.size);
      canvas.drawPath(star, glintPaint);
      canvas.restore();
    }

    picture.value = finishFrame(rec, state.frames);
  }, !reduced);

  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.layer]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Canvas style={StyleSheet.absoluteFill}>
          {!reduced && <Picture picture={picture} />}
          {/* snowflakes and baubles hanging in the top-right corner */}
          <Group
            transform={[
              { translateX: width - LIGHTS_W },
              { translateY: top },
              { scale: LIGHTS_W / lightsSize.width },
            ]}
          >
            <Skottie animation={anims.lights} frame={lightsFrame} />
          </Group>
          {/* 2027 in four glass baubles, beside them, their strings run up to the top */}
          {!closed &&
            STRING_XS.map((x) => (
              <Rect
                key={x}
                x={greetX + GREET_W * x - 0.6}
                y={top}
                width={1.2}
                height={GREET_DROP + 2}
                color="#e9c46a"
              />
            ))}
          {!closed && (
            <Group
              transform={[
                { translateX: greetX },
                { translateY: top + GREET_DROP },
                { scale: GREET_W / greetSize.width },
              ]}
            >
              <Skottie animation={anims.greeting} frame={greetFrame} />
            </Group>
          )}
        </Canvas>
      </View>
      {!closed && (
        <View
          pointerEvents="box-none"
          style={[styles.caption, { top: top + GREET_DROP + greetH, left: greetX, width: GREET_W }]}
        >
          <Pressable
            onPress={() => closeGreeting(year)}
            accessibilityRole="button"
            accessibilityLabel="Close the New Year greeting"
            hitSlop={12}
            style={styles.close}
          >
            <X size={11} color="rgba(255,255,255,0.9)" strokeWidth={2.6} />
          </Pressable>
          <Text
            accessibilityRole="text"
            className="font-extrabold uppercase"
            style={styles.captionText}
          >
            Happy New Year
          </Text>
        </View>
      )}
    </View>
  );
}

function mixRgbW(c: Rgb, t: number): Rgb {
  "worklet";
  return [
    c[0] + (255 - c[0]) * t,
    c[1] + (255 - c[1]) * t,
    c[2] + (255 - c[2]) * t,
  ] as unknown as Rgb;
}

function spawnGlint(width: number, height: number, anywhere: boolean): Glint {
  "worklet";
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -10,
    size: 3 + Math.random() * 3,
    fall: 12 + Math.random() * 16,
    phase: Math.random() * Math.PI * 2,
    sway: 6 + Math.random() * 14,
  };
}

/** A four-pointed glint `size` from its centre to each point. */
function glintPath(size: number) {
  "worklet";
  const path = Skia.Path.Make();
  for (let i = 0; i < 8; i++) {
    const reach = i % 2 === 0 ? size : size * 0.22;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    if (i === 0) path.moveTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    else path.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  path.close();
  return path;
}

const styles = StyleSheet.create({
  layer: { zIndex: 60 },
  caption: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  captionText: {
    fontSize: 9,
    letterSpacing: 0.5,
    color: "#ffce54",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: "rgba(14, 14, 20, 0.62)",
  },
  close: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(14, 14, 20, 0.7)",
  },
});
