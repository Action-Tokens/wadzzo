/** Custom map limits (docs/map-editor P4). */
export const MAP_LIMITS = {
  mapsPerBrand: 20,
  mapsPerPlatform: 50,
  /** Serialized MapDoc, in bytes. */
  draftBytes: 2 * 1024 * 1024,
  featuresPerMap: 5000,
  versionsKept: 50,
  /** `metadata` objects bigger than this (serialized) are dropped on save. */
  metadataBytes: 10 * 1024,
  nameLength: 80,
  descriptionLength: 500,
  drawLayers: 100,
} as const;

/** Bytes of a value once serialized as UTF-8 JSON. */
export function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}
