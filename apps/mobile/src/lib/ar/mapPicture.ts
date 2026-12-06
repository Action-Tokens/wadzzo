import AsyncStorage from "@react-native-async-storage/async-storage";
import { snapshotManager } from "@rnmapbox/maps";
import { useEffect, useState } from "react";

/**
 * Pictures for the map cards in the Maps & layers sheet (as on the web: wadzzoAR
 * `@wadzzo/ui/lib/map-snapshot`). A map's thumbnail when it has one; else the map drawn
 * off-screen from its own style at the fan's place (`snapshotManager`), one at a time, kept on
 * the device per style URL + rounded place. The URL carries the map's version, so a
 * republished map is drawn again. The file can be cleared by the system: `forgetPicture` on an
 * image error draws it again next time.
 */

export type PictureAt = { lng: number; lat: number; zoom: number };

const KEY = "wadzzo-map-snapshot:";
const TIMEOUT_MS = 20_000;
const memory = new Map<string, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();

/** Lng/lat to 2 decimals and a whole zoom, so a small pan reuses the picture. */
const roundAt = (at: PictureAt): PictureAt => ({
  lng: Math.round(at.lng * 100) / 100,
  lat: Math.round(at.lat * 100) / 100,
  zoom: Math.round(at.zoom),
});

const keyOf = (styleUrl: string, at: PictureAt | null) => (at ? `${styleUrl}@${at.lng},${at.lat},${at.zoom}` : styleUrl);

async function draw(styleUrl: string, at: PictureAt): Promise<string | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS));
  const snap = snapshotManager
    .takeSnap({
      styleURL: styleUrl,
      centerCoordinate: [at.lng, at.lat],
      // A little further out than the map, so the card shows the area around it.
      zoomLevel: Math.max(1, at.zoom - 1),
      width: 160,
      height: 104,
      writeToDisk: true,
      withLogo: false,
    })
    .catch(() => null);
  return Promise.race([snap, timeout]);
}

async function store(key: string, uri: string) {
  try {
    // Drop older versions of the same map first (same path, another ?v=).
    const path = key.split("?")[0]!;
    const keys = await AsyncStorage.getAllKeys();
    const stale = keys.filter((k) => k.startsWith(KEY + path) && k !== KEY + key);
    if (stale.length) await AsyncStorage.multiRemove(stale);
    await AsyncStorage.setItem(KEY + key, uri);
  } catch {
    // Storage blocked: it stays in memory for this run.
  }
}

function snapshot(styleUrl: string, at: PictureAt): Promise<string | null> {
  const key = keyOf(styleUrl, at);
  const known = memory.get(key);
  if (known) return known;
  const job = AsyncStorage.getItem(KEY + key)
    .catch(() => null)
    .then((saved) => {
      if (saved) return saved;
      const drawn = queue.then(() => draw(styleUrl, at));
      queue = drawn.catch(() => null);
      return drawn.then((uri) => {
        if (uri) void store(key, uri);
        else memory.delete(key); // try again next time
        return uri;
      });
    });
  memory.set(key, job);
  return job;
}

/** The picture file failed to load (cleared by the system): draw it again next time. */
export function forgetPicture(styleUrl: string, at: PictureAt | null) {
  const key = keyOf(styleUrl, at ? roundAt(at) : null);
  memory.delete(key);
  void AsyncStorage.removeItem(KEY + key).catch(() => undefined);
}

/**
 * The map's thumbnail, else a drawing of its style at `at` (null while it's drawn, or when it
 * can't be). `styleUrl` null or no place = nothing to draw.
 */
export function useMapPicture({
  thumbnailUrl,
  styleUrl,
  at,
}: {
  thumbnailUrl?: string | null;
  styleUrl: string | null;
  at: PictureAt | null;
}): { src: string | null; drawing: boolean } {
  const place = at ? roundAt(at) : null;
  const want = !thumbnailUrl && styleUrl && place ? keyOf(styleUrl, place) : null;
  const [drawn, setDrawn] = useState<{ key: string; src: string | null } | null>(null);
  const [lng, lat, zoom] = [place?.lng, place?.lat, place?.zoom];
  useEffect(() => {
    if (!want || !styleUrl || lng == null || lat == null || zoom == null) return;
    let live = true;
    void snapshot(styleUrl, { lng, lat, zoom }).then((src) => {
      if (live) setDrawn({ key: want, src });
    });
    return () => {
      live = false;
    };
  }, [want, styleUrl, lng, lat, zoom]);
  if (thumbnailUrl) return { src: thumbnailUrl, drawing: false };
  if (!want) return { src: null, drawing: false };
  if (drawn?.key === want) return { src: drawn.src, drawing: false };
  return { src: null, drawing: true };
}

/** The Default card: the app's own map (light/dark) at the fan's place, from Mapbox Static Images. */
export function defaultMapPicture(at: PictureAt | null, theme: "light" | "dark"): string | null {
  const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
  if (!token || !at) return null;
  const p = roundAt(at);
  const style = theme === "dark" ? "dark-v11" : "light-v11";
  return `https://api.mapbox.com/styles/v1/mapbox/${style}/static/${p.lng},${p.lat},${Math.max(0, p.zoom - 1)},0/320x208@2x?access_token=${token}&attribution=false&logo=false`;
}
