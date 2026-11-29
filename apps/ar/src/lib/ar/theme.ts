import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { platformBranding } from "@wadzzo/platform/branding";
import {
  onTabReturn,
  readSharedTheme,
  writeSharedTheme,
  type SharedTheme,
} from "@wadzzo/ui/lib/shared-theme";

/**
 * ── Theme ──────────────────────────────────────────────────────────────────
 *
 * Light/dark for the whole app — see the big doc comment at the top of
 * `arcade.css` for the full picture (why it exists, why `.dark` and not a
 * bespoke attribute, why the palettes aren't literal inversions of each
 * other). This file is the runtime half: where the choice is stored, how
 * "auto" resolves, and the hook the settings toggle drives.
 *
 * The other half is the inline script in `_document.tsx`'s `<Head>` — it has
 * to duplicate `STORAGE_KEY` and the resolve logic as a literal string,
 * since it runs before any module (this one included) has loaded. Keep the
 * two in sync by hand if either changes; there's no way to share the source
 * between a bundled module and a pre-hydration inline script without a build
 * step dedicated to it, which is a lot of machinery for four lines of logic.
 */

/** "contrast" is High contrast: the dark theme with stronger neutrals (`.dark.contrast` in arcade.css). */
export type ThemePreference = "auto" | "light" | "dark" | "contrast";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "wadzzo-ar-theme";

/** The two `theme-color` values — see the matching hex in `_document.tsx`. */
const THEME_COLOR: Record<ResolvedTheme, string> = {
  dark: platformBranding.colors.themeDark,
  light: platformBranding.colors.themeLight,
};

/**
 * Basemap style per theme, for every `react-map-gl` surface in the app (the
 * main map, the directions view, a collected card's mini-map).
 *
 * Declared once here rather than inline at each `<MapGL>`, because three
 * separate literals is three chances for one of them to keep showing a dark
 * basemap under light chrome — which is exactly the bug this fixes.
 */
export const MAP_STYLE: Record<ResolvedTheme, string> = {
  // "Wadzzo 3D Dark/Light" in Mapbox Studio (account: wadzzo) — Mapbox
  // Standard (3D buildings, landmarks, lighting) with a custom colour theme
  // generated from the arcade.css tokens (night / day light preset). Shared
  // by web, the mobile app and the brand portal. Recipe: docs/map-style.md.
  dark: "mapbox://styles/wadzzo/cmuwbonsf00rv01sdcun4fhdu",
  light: "mapbox://styles/wadzzo/cmuwc16ut00gz01sd6359b3sw",
};

/**
 * ── Map mode: 2D / 3D ──────────────────────────────────────────────────────
 *
 * "2d" is the default: a flat Mapbox Light (day) / Dark (night) basemap seen
 * straight down. "3d" is the Wadzzo 3D style above (Mapbox Standard with 3D
 * buildings), tilted. The choice is stored per device and shared by every map
 * in the app, so flipping it on the main map also applies to directions, a
 * collected card's mini-map and the embed.
 */
export type MapMode = "2d" | "3d";

export const MAP_MODE_STORAGE_KEY = "wadzzo-ar-map-mode";

export const MAP_STYLE_2D: Record<ResolvedTheme, string> = {
  dark: "mapbox://styles/mapbox/dark-v11",
  light: "mapbox://styles/mapbox/light-v11",
};

/**
 * ── Map type and terrain (the Layers panel) ────────────────────────────────
 *
 * "default" is the app's own look (above: Mapbox Light / Dark flat, Wadzzo 3D tilted). The
 * others are Mapbox's own styles; Streets and Satellite have a 3D (Mapbox Standard) version,
 * Outdoors, Light and Dark are tilted flat in 3D. Terrain adds hill shading and contour lines
 * over any of them. Both are stored per device and shared by every map, like 2D/3D.
 */
export const MAP_BASES = ["default", "streets", "outdoors", "satellite", "light", "dark"] as const;
export type MapBase = (typeof MAP_BASES)[number];

export const MAP_BASE_LABEL: Record<MapBase, string> = {
  default: "Default",
  streets: "Streets",
  outdoors: "Outdoors",
  satellite: "Satellite",
  light: "Light",
  dark: "Dark",
};

const MAPBOX_2D: Record<Exclude<MapBase, "default">, string> = {
  streets: "mapbox://styles/mapbox/streets-v12",
  outdoors: "mapbox://styles/mapbox/outdoors-v12",
  satellite: "mapbox://styles/mapbox/satellite-streets-v12",
  light: "mapbox://styles/mapbox/light-v11",
  dark: "mapbox://styles/mapbox/dark-v11",
};

const MAPBOX_3D: Partial<Record<MapBase, string>> = {
  streets: "mapbox://styles/mapbox/standard",
  satellite: "mapbox://styles/mapbox/standard-satellite",
};

/** The basemap style for a mode + live theme + map type. */
export function mapStyleFor(
  mode: MapMode,
  theme: ResolvedTheme,
  base: MapBase = "default",
): string {
  if (base === "default") return mode === "3d" ? MAP_STYLE[theme] : MAP_STYLE_2D[theme];
  return (mode === "3d" ? MAPBOX_3D[base] : undefined) ?? MAPBOX_2D[base];
}

/** Whether a map type has a 3D version (Default, Streets, Satellite); the others stay flat. */
export const baseSupports3d = (base: MapBase) => base === "default" || Boolean(MAPBOX_3D[base]);

/** The mode a map is drawn in: the viewer's choice, but always 2D on a map without 3D. */
export const effectiveMode = (mode: MapMode, supports3d: boolean): MapMode =>
  supports3d ? mode : "2d";

// Whether the main map (or an embed) on screen has a 3D view, for controls outside it (the
// rail's 2D / 3D button, Settings). Set by the map; null when no map is shown.
const shownListeners = new Set<() => void>();
let shown3d: boolean | null = null;
export function setShownMap3d(v: boolean | null) {
  if (shown3d === v) return;
  shown3d = v;
  shownListeners.forEach((l) => l());
}
const subscribeShown = (l: () => void) => {
  shownListeners.add(l);
  return () => void shownListeners.delete(l);
};

/**
 * Whether 3D can be switched on: the map on screen has a 3D view, or (with no map on screen,
 * as in Settings) the chosen map type has one.
 */
export function useCan3d(): boolean {
  const base = useMapBase();
  const shown = useSyncExternalStore(
    subscribeShown,
    () => shown3d,
    () => null,
  );
  return shown ?? baseSupports3d(base);
}

/** The 2D / 3D mode a map of this type is drawn in (2D for types without 3D). */
export function useMapModeFor(base: MapBase): MapMode {
  return effectiveMode(useMapMode(), baseSupports3d(base));
}

/** Whether that style is Mapbox Standard (it has slots: extra layers go in "bottom"). */
export function isStandardStyle(mode: MapMode, base: MapBase): boolean {
  return mode === "3d" && (base === "default" || Boolean(MAPBOX_3D[base]));
}

/** A small stored choice, kept per device and shared live between every map. */
function storedChoice<T extends string>(key: string, fallback: T, valid: readonly T[]) {
  const listeners = new Set<() => void>();
  let memory: T | null = null;
  const read = (): T => {
    if (memory) return memory;
    try {
      const v = window.localStorage.getItem(key) as T | null;
      return v && valid.includes(v) ? v : fallback;
    } catch {
      return fallback;
    }
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) {
        memory = null;
        listener();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  };
  const write = (v: T) => {
    memory = v;
    try {
      window.localStorage.setItem(key, v);
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
    listeners.forEach((l) => l());
  };
  const use = () => useSyncExternalStore(subscribe, read, () => fallback);
  return { use, write };
}

const mapBase = storedChoice<MapBase>("wadzzo-ar-map-base", "default", MAP_BASES);
const mapTerrain = storedChoice<"on" | "off">("wadzzo-ar-map-terrain", "off", ["on", "off"]);

/** The map type every map uses. */
export const useMapBase = mapBase.use;
export const setMapBase = mapBase.write;
/** Hill shading and contours over the map. */
export const useMapTerrain = () => mapTerrain.use() === "on";
export const setMapTerrain = (on: boolean) => mapTerrain.write(on ? "on" : "off");

/** The style URL for the live mode, theme and map type. */
export function useMapStyle(): string {
  const mode = useMapMode();
  const theme = useResolvedTheme();
  const base = useMapBase();
  return mapStyleFor(mode, theme, base);
}

const mapModeListeners = new Set<() => void>();
/** Holds the choice when localStorage is unavailable, so the toggle still works for the session. */
let memoryMapMode: MapMode | null = null;

function readMapMode(): MapMode {
  if (memoryMapMode) return memoryMapMode;
  try {
    return window.localStorage.getItem(MAP_MODE_STORAGE_KEY) === "3d" ? "3d" : "2d";
  } catch {
    return "2d";
  }
}

function subscribeMapMode(listener: () => void) {
  mapModeListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === MAP_MODE_STORAGE_KEY) {
      memoryMapMode = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    mapModeListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setMapMode(mode: MapMode) {
  memoryMapMode = mode;
  try {
    window.localStorage.setItem(MAP_MODE_STORAGE_KEY, mode);
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  mapModeListeners.forEach((l) => l());
}

/** The shared 2D/3D choice. "2d" on the server and until hydrated, like `useResolvedTheme`. */
export function useMapMode(): MapMode {
  return useSyncExternalStore(subscribeMapMode, readMapMode, () => "2d" as MapMode);
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "auto" || value === "light" || value === "dark" || value === "contrast";
}

/**
 * The theme is shared with the other Wadzzo sites through a cookie (`@wadzzo/ui/lib/shared-theme`),
 * whose word for "auto" is "system".
 */
const toShared = (pref: ThemePreference): SharedTheme => (pref === "auto" ? "system" : pref);
const fromShared = (theme: SharedTheme): ThemePreference => (theme === "system" ? "auto" : theme);

/** Safe against SSR (no `window`) and a disabled/unavailable localStorage. */
export function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "auto";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : "auto";
  } catch {
    return "auto";
  }
}

function writeStoredPreference(pref: ThemePreference) {
  writeSharedTheme(toShared(pref));
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Private-browsing quota, or storage disabled entirely. The choice just
    // won't survive a reload — no worse than not having this feature at all,
    // and not worth surfacing an error over.
  }
}

function systemPrefersLight(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: light)").matches
  );
}

/** "auto" resolved against the OS preference; "contrast" is dark underneath; "light"/"dark" pass through. */
export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "contrast") return "dark";
  if (pref === "light" || pref === "dark") return pref;
  return systemPrefersLight() ? "light" : "dark";
}

/** Apply a resolved theme to the document — the `.dark` class and the
 * `theme-color` meta tag, the two things a plain CSS rule can't reach for
 * itself. Everything else repaints on its own once the class changes,
 * because every color in the app is one `--ar-*` token away from `.dark`. */
export function applyTheme(theme: ResolvedTheme, contrast = false) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.classList.toggle("contrast", contrast);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLOR[theme]);
}

/**
 * Just "which theme is live right now", for things CSS can't reach.
 *
 * Mapbox is the reason this exists: its basemap is a style URL chosen in JS,
 * not a colour a token can repaint, so a map has to actually *know* the theme
 * to swap `dark-v11` for `light-v11`.
 *
 * Observes the `dark` class on `<html>` rather than reading the stored
 * preference, deliberately. That class is the single thing every other part of
 * this system already agrees on — the boot script sets it, `useTheme` sets it,
 * the OS listener sets it — so watching it works no matter which of those
 * moved last, and needs no second copy of the preference/`matchMedia` logic.
 * Several components can call this freely; each just holds one
 * `MutationObserver`, not another listener stack.
 *
 * Starts as "dark" on the server and on first render, matching the
 * `class="dark"` that `_document.tsx` server-renders — so the markup React
 * hydrates against is the markup it rendered, and the effect corrects it
 * immediately after if the real theme is light.
 */
export function useResolvedTheme(): ResolvedTheme {
  const [theme, setTheme] = useState<ResolvedTheme>("dark");

  useEffect(() => {
    const read = (): ResolvedTheme =>
      document.documentElement.classList.contains("dark") ? "dark" : "light";

    setTheme(read());

    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  return theme;
}

/**
 * True once the real theme has been read from `<html>`. `useResolvedTheme`
 * answers "dark" until its effect runs, so a map created straight away starts
 * on the dark style and is swapped to the light one mid-load, which makes
 * Mapbox Standard throw ("reading 'get'" in addImages). Maps wait for this.
 */
export function useThemeRead(): boolean {
  const [read, setRead] = useState(false);
  useEffect(() => setRead(true), []);
  return read;
}

/**
 * Reads and writes the theme preference, applying it as it changes.
 *
 * Deliberately does *not* apply anything on its first render — the inline
 * boot script in `_document.tsx` already did, before this component or any
 * other ever mounted, which is what keeps first paint from flashing the
 * wrong theme. This hook's own effects only need to handle what happens
 * *after* that: the settings toggle calling `setPreference`, and — while the
 * preference is "auto" — the OS theme changing live under a session that's
 * already open.
 */
export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(readStoredPreference);
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(preference));

  const setPreference = useCallback((pref: ThemePreference) => {
    setPreferenceState(pref);
    writeStoredPreference(pref);
    const next = resolveTheme(pref);
    setResolved(next);
    applyTheme(next, pref === "contrast");
  }, []);

  // A change picked up from another Wadzzo site (see `useSharedThemeSync`).
  useEffect(() => {
    const onChange = () => {
      const pref = readStoredPreference();
      setPreferenceState(pref);
      setResolved(resolveTheme(pref));
    };
    themeListeners.add(onChange);
    return () => {
      themeListeners.delete(onChange);
    };
  }, []);

  // Follow the OS live while — and only while — nothing's been chosen
  // explicitly. A manual "light" or "dark" is a deliberate override; the
  // system changing its mind shouldn't quietly undo it.
  useEffect(() => {
    if (preference !== "auto" || typeof window === "undefined") return;
    if (typeof window.matchMedia !== "function") return;

    const mql = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      const next = resolveTheme("auto");
      setResolved(next);
      applyTheme(next);
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [preference]);

  return { preference, resolved, setPreference };
}

const themeListeners = new Set<() => void>();

/**
 * Keeps the theme in step with the other Wadzzo sites (mounted once, in the root layout). The
 * boot script already applied the shared cookie on load; this takes over afterwards: the stored
 * choice is written to the cookie once (an older device that only had it in localStorage), and
 * when the tab comes back into view a change made on another site is applied here.
 */
export function useSharedThemeSync() {
  useEffect(() => {
    if (!readSharedTheme()) writeSharedTheme(toShared(readStoredPreference()));
    return onTabReturn(() => {
      const shared = readSharedTheme();
      if (!shared) return;
      const pref = fromShared(shared);
      if (pref === readStoredPreference()) return;
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, pref);
      } catch {
        // storage blocked: still apply it for this page
      }
      applyTheme(resolveTheme(pref), pref === "contrast");
      themeListeners.forEach((l) => l());
    });
  }, []);
}
