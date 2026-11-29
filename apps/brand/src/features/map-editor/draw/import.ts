import { gpx, kml } from "@tmcw/togeojson";

import { importGeoJSON, type ImportResult } from "@wadzzo/map-style";

/** Files larger than this aren't read (the whole draft is limited to 2 MB anyway). */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** A GeoJSON, KML or GPX file → draw features (Multi* geometries split so they stay editable). */
export async function readDrawingFile(file: File, room: number): Promise<ImportResult> {
  if (file.size > MAX_FILE_BYTES) throw new Error("That file is too big (5 MB at most).");
  const text = await file.text();
  const name = file.name.toLowerCase();
  let data: unknown;
  if (name.endsWith(".kml") || name.endsWith(".gpx")) {
    const xml = new DOMParser().parseFromString(text, "application/xml");
    if (xml.querySelector("parsererror")) throw new Error("That file isn't valid XML.");
    data = name.endsWith(".kml") ? kml(xml) : gpx(xml);
  } else {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("That file isn't valid JSON.");
    }
  }
  const split = splitMulti(data);
  return importGeoJSON(
    Array.isArray(split) ? { type: "FeatureCollection", features: split } : split,
    room,
  );
}

/** MultiPoint / MultiLineString / MultiPolygon features → one feature per part. */
function splitMulti(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const d = data as {
    type?: string;
    features?: unknown[];
    geometry?: { type: string; coordinates?: unknown[] };
  };
  if (d.type === "FeatureCollection" && Array.isArray(d.features))
    return {
      ...d,
      features: d.features.flatMap((f) => {
        const r = splitMulti(f);
        return Array.isArray(r) ? (r as unknown[]) : [r];
      }),
    };
  if (
    d.type === "Feature" &&
    d.geometry?.type.startsWith("Multi") &&
    Array.isArray(d.geometry.coordinates)
  ) {
    const single = d.geometry.type.slice(5);
    return d.geometry.coordinates.map((coordinates) => ({
      ...d,
      geometry: { type: single, coordinates },
    }));
  }
  return data;
}
