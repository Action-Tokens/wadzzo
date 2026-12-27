import * as THREE from "three";

import { isPinGame, pinGame, type PinGameId } from "@wadzzo/ar-core/ar/games";
import type { Rarity } from "@wadzzo/ar-core/ar/types";

import { createAnchor, type ReadView } from "./anchor";
import { balance } from "./games/balance";
import { belt } from "./games/belt";
import { crane } from "./games/crane";
import { dig } from "./games/dig";
import { domes } from "./games/domes";
import { float } from "./games/float";
import { foundry } from "./games/foundry";
import { gears } from "./games/gears";
import { ice } from "./games/ice";
import { lander } from "./games/lander";
import { lockpick } from "./games/lockpick";
import { maze } from "./games/maze";
import { mint } from "./games/mint";
import { mirrors } from "./games/mirrors";
import { mosaic } from "./games/mosaic";
import { patch } from "./games/patch";
import { peel } from "./games/peel";
import { plinko } from "./games/plinko";
import { polish } from "./games/polish";
import { pressure } from "./games/pressure";
import { restore } from "./games/restore";
import { rings } from "./games/rings";
import { safe } from "./games/safe";
import { slide } from "./games/slide";
import { sling } from "./games/sling";
import { tones } from "./games/tones";
import { tower } from "./games/tower";
import { tuner } from "./games/tuner";
import { wheel } from "./games/wheel";
import { winch } from "./games/winch";
import { createMedal } from "./medal";
import { createSound } from "./sound";
import { createStage, type Point } from "./stage";
import { addStyle } from "./style";
import type { Game, GameContext, RunningGame } from "./types";

export type { ArView } from "./anchor";

const GAMES: Record<PinGameId, Game> = {
  sling,
  plinko,
  safe,
  crane,
  ice,
  mint,
  domes,
  tower,
  dig,
  rings,
  wheel,
  lander,
  tones,
  maze,
  slide,
  mosaic,
  mirrors,
  foundry,
  peel,
  balance,
  gears,
  patch,
  float,
  winch,
  polish,
  pressure,
  lockpick,
  tuner,
  belt,
  restore,
};

/** Tries before the easier game is offered, and how long a stuck fan waits for the same offer. */
const MISSES_BEFORE_EASY = 3;
const SECONDS_BEFORE_EASY = 30;
/** How long the easier game's ring is held. */
const HOLD_MS = 1600;

export interface PlayOptions {
  /** A game id (`ArPinGame.id`). One this build doesn't know plays the easier game. */
  game: string;
  pin: { title: string; brandName?: string; rarity?: Rarity; imageUrl?: string | null };
  /** Whether sound starts on. */
  sound?: boolean;
  /** Vibrates the phone; the browser's own vibration when left out, nothing when null. */
  buzz?: ((pattern: number | number[]) => void) | null;
  /** Space the phone's notch and home bar need, as CSS lengths. */
  insets?: { top?: string; bottom?: string };
  /**
   * Plays the game in the AR view: the live camera behind `host` shows through, and the game stands
   * at one spot in the world. Called every frame for how the phone is held; null when unknown.
   */
  view?: ReadView;
  /** Shown under the pin once it is won. Default: "Collecting your pin…". */
  wonText?: string;
  /** Won. The game is still on screen: the caller closes it. Called once. */
  onWin: () => void;
  /** The fan closed it without winning. It has already been taken down. */
  onClose: () => void;
}

export interface PlayHandle {
  close(): void;
  /** Which game is on ("hold" = the easier one) and its state, for the automated checks. */
  inspect(): { game: string; state: object };
}

/** Drawn here, never from a pin: the only markup the shell writes. */
const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const SPEAKER = '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/>';
const ICON = {
  sound: icon(
    `${SPEAKER}<path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18.2 6.3a8 8 0 0 1 0 11.4"/>`,
  ),
  muted: icon(`${SPEAKER}<path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/>`),
  close: icon('<path d="M6 6l12 12"/><path d="M18 6 6 18"/>'),
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  // Always text, never markup: titles are written by brands.
  if (text !== undefined) e.textContent = text;
  return e;
};

/**
 * Opens a collect game inside `host` (which must be positioned) and calls `onWin` once the pin is
 * won. There is no way past it but playing: a phone that can't draw 3D, and a fan who can't manage
 * the aiming, get a simple "hold the ring" game instead.
 *
 * A win here proves nothing: the server still checks range, stock and repeats on every collect.
 */
export function playPinGame(host: HTMLElement, o: PlayOptions): PlayHandle {
  addStyle();
  const sound = createSound(o.sound ?? true);
  const buzz =
    o.buzz === null
      ? () => undefined
      : (o.buzz ?? ((p: number | number[]) => void navigator.vibrate?.(p)));

  const root = el("div", o.view ? "wpg wpg-see" : "wpg");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.tabIndex = -1;
  const head = el("header", "wpg-head");
  const top = el("div", "wpg-bar");
  const names = el("div");
  const title = el("h2");
  names.append(el("p", undefined, o.pin.title), title);
  const soundBtn = el("button", "wpg-round");
  const closeBtn = el("button", "wpg-round");
  closeBtn.innerHTML = ICON.close;
  closeBtn.setAttribute("aria-label", "Close the game");
  soundBtn.setAttribute("aria-label", "Sound");
  soundBtn.type = closeBtn.type = "button";
  top.append(names, soundBtn, closeBtn);
  head.append(top);
  const stageEl = el("div", "wpg-stage");
  const foot = el("footer", "wpg-foot");
  const say = el("p", "wpg-say");
  say.setAttribute("role", "status");
  const bar = el("div", "wpg-progress");
  const how = el("p", "wpg-how");
  const easy = el("button", "wpg-pill", "Too tricky? Hold to catch it");
  easy.type = "button";
  const panel = el("div", "wpg-panel");
  panel.append(say, bar, how, easy);
  foot.append(panel);
  const guide = el("div", "wpg-guide");
  const arrow = el("i", undefined, "➜");
  arrow.setAttribute("aria-hidden", "true");
  const bring = el("button", "wpg-pill", "Bring it here");
  bring.type = "button";
  guide.append(arrow, el("p", undefined, "The game is this way"), bring);
  guide.hidden = true;
  root.append(head, stageEl, foot, guide);
  if (o.insets?.top) head.style.paddingTop = `calc(${o.insets.top} + 12px)`;
  if (o.insets?.bottom) foot.style.paddingBottom = `calc(${o.insets.bottom} + 12px)`;
  host.append(root);

  const anchor =
    o.view && createAnchor(o.view, () => ({ top: head.offsetHeight, bottom: foot.offsetHeight }));
  /** Turned away from the game: points back to it. */
  const showGuide = (camera: THREE.PerspectiveCamera) => {
    const away = won ? null : (anchor?.away(camera) ?? null);
    guide.hidden = away === null;
    if (away !== null) arrow.style.transform = `rotate(${away}rad)`;
  };

  // A long press on a phone picks the nearest text it can, even outside the game: while one is on,
  // nothing on the page can be selected.
  const page = document.documentElement;
  page.classList.add("wpg-on");
  window.getSelection()?.removeAllRanges();
  const never = (e: Event) => e.preventDefault();
  stageEl.addEventListener("touchstart", never, { passive: false });
  root.addEventListener("selectstart", never);
  root.addEventListener("contextmenu", never);

  let closed = false;
  let won = false;
  let playing = { game: "", state: {} as object };
  let stopGame = () => undefined as void;
  let sayTimer: ReturnType<typeof setTimeout> | undefined;

  const showSay = (text: string) => {
    say.textContent = text;
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => (say.textContent = ""), 2800);
  };
  const win = () => {
    if (won || closed) return;
    won = true;
    easy.hidden = true;
    clearTimeout(sayTimer);
    say.textContent = o.wonText ?? "Collecting your pin…";
    how.textContent = "";
    sound.chime();
    buzz([30, 60, 80]);
    o.onWin();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(sayTimer);
    clearTimeout(easyTimer);
    stopGame();
    sound.close();
    root.remove();
    if (!document.querySelector(".wpg")) page.classList.remove("wpg-on");
  };
  const label = () => {
    soundBtn.innerHTML = sound.muted ? ICON.muted : ICON.sound;
    soundBtn.setAttribute("aria-pressed", String(!sound.muted));
  };
  label();
  soundBtn.onclick = () => {
    sound.muted = !sound.muted;
    label();
  };
  closeBtn.onclick = () => {
    if (won) return; // already collecting
    close();
    o.onClose();
  };

  function setUp(name: string, text: string) {
    title.textContent = name;
    root.setAttribute("aria-label", `${name}: ${o.pin.title}`);
    how.textContent = text;
    how.hidden = false;
    bar.replaceChildren();
    bar.hidden = true;
  }

  // ── The easier game: no 3D, no aiming, and works from a keyboard ────────
  function playHold() {
    stopGame();
    clearTimeout(easyTimer);
    easy.hidden = true;
    stageEl.replaceChildren();
    setUp("Hold to catch", "Press the pin and keep holding until the ring is full.");
    const wrap = el("div", "wpg-hold");
    const ring = el("button", "wpg-ring");
    ring.type = "button";
    ring.setAttribute("aria-label", `Hold to catch ${o.pin.title}`);
    const face = el("span", undefined, [...o.pin.title.trim()][0]?.toUpperCase() ?? "?");
    if (o.pin.imageUrl) {
      const img = new Image();
      img.onload = () => {
        face.textContent = "";
        face.style.backgroundImage = `url("${CSS.escape(img.src)}")`;
      };
      img.src = o.pin.imageUrl;
    }
    ring.append(face);
    wrap.append(ring);
    stageEl.append(wrap);

    // Over the live camera the ring hangs at its spot in the world, like the games.
    let follow = 0;
    if (anchor) {
      const camera = new THREE.PerspectiveCamera();
      const middle = new THREE.Vector3();
      const size = () => ({ w: stageEl.clientWidth || 1, h: stageEl.clientHeight || 1 });
      anchor.setArea(3, 3, middle);
      const put = () => anchor.place(camera, size());
      put();
      bring.onclick = put;
      const track = () => {
        follow = requestAnimationFrame(track);
        const s = size();
        anchor.follow(camera, s);
        const p = middle.set(0, 0, 0).project(camera);
        const seen = p.z < 1;
        wrap.style.visibility = seen ? "" : "hidden";
        if (seen) wrap.style.transform = `translate(${(p.x * s.w) / 2}px,${(-p.y * s.h) / 2}px)`;
        showGuide(camera);
      };
      track();
    }

    const state = { filled: 0 };
    let held = false;
    let last = 0;
    let raf = 0;
    const step = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      state.filled = Math.min(1, Math.max(0, state.filled + (held ? dt : -dt * 2) / HOLD_MS));
      ring.style.setProperty("--p", String(state.filled));
      if (state.filled >= 1) return win();
      if (held || state.filled > 0) raf = requestAnimationFrame(step);
      else raf = 0;
    };
    const press = () => {
      if (held || won) return;
      held = true;
      sound.click();
      buzz(12);
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(step);
    };
    const letGo = () => {
      if (held && state.filled < 1) showSay("Keep holding until it's full.");
      held = false;
    };
    ring.onpointerdown = (e) => {
      ring.setPointerCapture(e.pointerId);
      press();
    };
    ring.onpointerup = ring.onpointercancel = ring.onblur = letGo;
    ring.oncontextmenu = (e) => e.preventDefault();
    ring.onkeydown = (e) => {
      if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      press();
    };
    ring.onkeyup = letGo;
    ring.focus({ preventScroll: true });
    playing = { game: "hold", state };
    stopGame = () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(follow);
    };
  }

  // ── The 3D games ────────────────────────────────────────────────────────
  function play3d(id: PinGameId) {
    const info = pinGame(id);
    setUp(info.name, info.how);
    const canvas = el("canvas");
    canvas.setAttribute("aria-label", `${info.name}. ${info.how}`);
    stageEl.append(canvas);
    const stage = createStage(canvas, anchor);
    const medal = createMedal(o.pin);
    let raf = 0;
    const resize = new ResizeObserver(() => stage.resize());
    stopGame = () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      medal.dispose();
      stage.dispose();
    };
    // The phone took the graphics back (it ran short of memory): carry on with the easier game.
    const lost = () => {
      if (!closed && !won) playHold();
    };
    canvas.addEventListener("webglcontextlost", lost);

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tweens: { t: number; dur: number; fn?: (t: number) => void; then?: () => void }[] = [];
    let shake = 0;
    let misses = 0;
    const ctx: GameContext = {
      scene: stage.scene,
      camera: stage.camera,
      particles: stage.particles,
      seeThrough: Boolean(anchor),
      frame: stage.frame,
      hit: stage.hit,
      project: stage.project,
      medal: medal.group,
      face: medal.face,
      sound,
      loop: (l) => sound.loop(l),
      buzz,
      say: showSay,
      progress(done, of) {
        bar.hidden = false;
        bar.replaceChildren(...Array.from({ length: of }, (_, i) => el("i", i < done ? "on" : "")));
      },
      tween: (dur, fn, then) => void tweens.push({ t: 0, dur, fn, then }),
      after: (dur, then) => void tweens.push({ t: 0, dur, then }),
      shake(amount) {
        if (!still) shake = Math.max(shake, amount);
      },
      miss() {
        if (++misses >= MISSES_BEFORE_EASY) offerEasy();
      },
      win,
    };
    const game: RunningGame = GAMES[id](ctx);
    playing = { game: id, state: game.state };
    bring.onclick = () => anchor?.place(stage.camera, stage.size);

    const point = (e: PointerEvent): Point => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    // One finger plays; a second one touching the screen is ignored.
    let finger: number | null = null;
    canvas.onpointerdown = (e) => {
      if (finger !== null || won) return;
      finger = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      sound.ready();
      game.down?.(point(e));
    };
    canvas.onpointermove = (e) => {
      if (e.pointerId === finger) game.move?.(point(e));
    };
    canvas.onpointerup = canvas.onpointercancel = (e) => {
      if (e.pointerId !== finger) return;
      finger = null;
      game.up?.();
    };

    let last = performance.now();
    let time = 0;
    const at: THREE.Vector3 = stage.camera.position.clone();
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      time += dt;
      for (const tw of [...tweens]) {
        tw.t += dt;
        const k = Math.min(1, tw.t / tw.dur);
        tw.fn?.(k);
        if (k === 1) {
          tweens.splice(tweens.indexOf(tw), 1);
          tw.then?.();
        }
      }
      // A win may have closed the game from inside a tween.
      if (closed) return;
      anchor?.follow(stage.camera, stage.size);
      if (anchor) showGuide(stage.camera);
      stage.particles.update(dt);
      game.update?.(dt, time);
      const cam = stage.camera;
      at.copy(cam.position);
      if (shake > 0.001) {
        cam.position.x += (Math.random() - 0.5) * shake;
        cam.position.y += (Math.random() - 0.5) * shake;
        shake *= 0.002 ** dt;
      }
      stage.renderer.render(stage.scene, cam);
      cam.position.copy(at);
    };
    raf = requestAnimationFrame(step);
    resize.observe(canvas);
  }

  const offerEasy = () => {
    if (closed || won) return;
    // In place of the instructions, so it never covers the game.
    easy.hidden = false;
    how.hidden = true;
  };
  easy.hidden = true;
  easy.onclick = playHold;
  const easyTimer = setTimeout(offerEasy, SECONDS_BEFORE_EASY * 1000);

  if (isPinGame(o.game)) {
    try {
      play3d(o.game);
    } catch (err) {
      console.warn("[pin-games] 3D isn't available here, playing the easier game", err);
      playHold();
    }
  } else playHold();
  if (playing.game !== "hold") root.focus({ preventScroll: true });

  return { close, inspect: () => playing };
}
