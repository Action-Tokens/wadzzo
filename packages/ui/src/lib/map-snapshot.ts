"use client";

import { useEffect, useState } from "react";

/**
 * A picture of a published custom map for when it has no thumbnail (one published without the
 * editor's Publish dialog, or whose upload failed): the map is drawn off-screen from its own
 * style (at `at`, else its opening view), snapshotted, and removed. One at a time (one WebGL
 * context), and cached per style URL and place in memory and on the device; the URL carries
 * the version, so a republished map is drawn again. mapbox-gl comes from the app (`load`), so this package doesn't
 * depend on it.
 */

/** Where to draw: the place being looked at (rounded, so a small pan reuses the picture). */
export type PictureAt = { lng: number; lat: number; zoom: number };

type SnapMap = {
  once: (event: string, cb: () => void) => unknown;
  getCanvas: () => HTMLCanvasElement;
  getStyle: () => { center?: [number, number]; zoom?: number } | undefined;
  setStyle: (style: string, options?: { diff?: boolean }) => unknown;
  jumpTo: (o: { center?: [number, number]; zoom?: number }) => unknown;
  remove: () => void;
};
type MapboxModule = { Map: new (options: Record<string, unknown>) => SnapMap };

/** `() => import("mapbox-gl")`. */
export type MapboxLoader = () => Promise<unknown>;

const WIDTH = 320;
const HEIGHT = 208;
const KEY = "wadzzo-map-snapshot:";
const memory = new Map<string, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();

function stored(url: string): string | null {
  try {
    return window.localStorage.getItem(KEY + url);
  } catch {
    return null;
  }
}

function store(url: string, picture: string) {
  try {
    // Drop older versions of the same map first (same path, another ?v=).
    const path = url.split("?")[0];
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(KEY + path) && k !== KEY + url) window.localStorage.removeItem(k);
    }
    window.localStorage.setItem(KEY + url, picture);
  } catch {
    // Storage full or blocked: it stays in memory for this visit.
  }
}

/**
 * One off-screen map, reused for every picture (a new style each time): one WebGL context, and
 * no teardown while it's still loading (mapbox-gl throws from its workers when a map is removed
 * mid-load). Removed after a while unused.
 */
let host: { map: SnapMap; box: HTMLDivElement } | null = null;
let retire: number | undefined;
const RETIRE_AFTER = 30_000;

async function draw(
  load: MapboxLoader,
  styleUrl: string,
  token: string,
  at: PictureAt | null,
): Promise<string | null> {
  window.clearTimeout(retire);
  const style = new URL(styleUrl, window.location.origin).href;
  // A little further out than the map, so the card shows the area around it.
  const camera = at
    ? { center: [at.lng, at.lat] as [number, number], zoom: Math.max(0, at.zoom - 1) }
    : null;
  try {
    const ready = new Promise<boolean>((resolve) => {
      const start = (m: SnapMap) => {
        const timer = window.setTimeout(() => resolve(false), 20_000);
        m.once("style.load", () => {
          if (camera) m.jumpTo(camera);
          else {
            // No place given: the style's own opening view.
            const s = m.getStyle();
            if (s?.center) m.jumpTo({ center: s.center, zoom: Math.max(0, (s.zoom ?? 1) - 1) });
          }
          m.once("idle", () => {
            window.clearTimeout(timer);
            resolve(true);
          });
        });
      };
      if (host) {
        start(host.map);
        host.map.setStyle(style, { diff: false });
      } else {
        void load().then(
          (loaded) => {
            const mod = loaded as MapboxModule | { default: MapboxModule };
            const mapboxgl = "default" in mod ? mod.default : mod;
            const box = document.createElement("div");
            box.setAttribute("aria-hidden", "true");
            Object.assign(box.style, {
              position: "fixed",
              left: "-10000px",
              top: "0",
              width: `${WIDTH}px`,
              height: `${HEIGHT}px`,
              pointerEvents: "none",
            });
            document.body.appendChild(box);
            const map = new mapboxgl.Map({
              container: box,
              style,
              accessToken: token,
              interactive: false,
              attributionControl: false,
              preserveDrawingBuffer: true,
              fadeDuration: 0,
              pixelRatio: 2,
              ...(camera ?? {}),
            });
            host = { map, box };
            start(map);
          },
          () => resolve(false),
        );
      }
    });
    const ok = await ready;
    return ok && host ? host.map.getCanvas().toDataURL("image/jpeg", 0.82) : null;
  } catch {
    return null;
  } finally {
    retire = window.setTimeout(() => {
      host?.map.remove();
      host?.box.remove();
      host = null;
    }, RETIRE_AFTER);
  }
}

const roundAt = (at: PictureAt | null | undefined): PictureAt | null =>
  at
    ? {
        lng: Math.round(at.lng * 100) / 100,
        lat: Math.round(at.lat * 100) / 100,
        zoom: Math.round(at.zoom),
      }
    : null;

function snapshot(
  load: MapboxLoader,
  styleUrl: string,
  token: string,
  at: PictureAt | null,
): Promise<string | null> {
  // The style URL first (older versions are dropped by its path), then the place.
  const key = at ? `${styleUrl}@${at.lng},${at.lat},${at.zoom}` : styleUrl;
  let job = memory.get(key);
  if (job) return job;
  const saved = stored(key);
  if (saved) {
    job = Promise.resolve(saved);
  } else {
    job = queue
      .then(() => draw(load, styleUrl, token, at))
      .then((picture) => {
        if (picture) store(key, picture);
        else memory.delete(key); // try again next time
        return picture;
      });
    queue = job.catch(() => null);
  }
  memory.set(key, job);
  return job;
}

/**
 * The map's thumbnail, else a snapshot of its style (null while it's drawn, or when it can't
 * be). `styleUrl` null = nothing to draw (Default, or a draft with no published style).
 */
export function useMapPicture({
  thumbnailUrl,
  styleUrl,
  token,
  load,
  at,
}: {
  thumbnailUrl?: string | null;
  styleUrl: string | null;
  token?: string;
  load: MapboxLoader;
  /** Draw here rather than at the map's opening view. */
  at?: PictureAt | null;
}): { src: string | null; drawing: boolean } {
  const place = roundAt(at);
  const placeKey = place ? `${place.lng},${place.lat},${place.zoom}` : "";
  const want = !thumbnailUrl && styleUrl && token ? `${styleUrl}#${placeKey}` : null;
  const [drawn, setDrawn] = useState<{ url: string; src: string | null } | null>(null);
  useEffect(() => {
    if (!want || !styleUrl || !token) return;
    let live = true;
    const [lng, lat, zoom] = placeKey ? placeKey.split(",").map(Number) : [];
    const spot = placeKey ? { lng: lng!, lat: lat!, zoom: zoom! } : null;
    void snapshot(load, styleUrl, token, spot).then((src) => {
      if (live) setDrawn({ url: want, src });
    });
    return () => {
      live = false;
    };
  }, [want, styleUrl, placeKey, token, load]);
  if (thumbnailUrl) return { src: thumbnailUrl, drawing: false };
  if (!want) return { src: null, drawing: false };
  if (drawn?.url === want) return { src: drawn.src, drawing: false };
  return { src: null, drawing: true };
}
