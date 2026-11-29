import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { z } from "zod";

import type { MapDoc } from "./doc";
import { TEMPLATE_IDS } from "./doc";
import { MAP_LIMITS } from "./limits";

/**
 * Zod schema of MapDoc (docs/map-editor §5.1). It checks the document's shape; the styles
 * themselves are checked against the Mapbox style spec by `validateDoc()` (drafts may hold spec
 * errors, publishing may not) and made safe by `sanitizeDoc()`.
 */

const color = z.string().min(1).max(64);
const lngLat = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

export const drawStyleSchema = z
  .object({
    fillColor: color,
    fillOpacity: z.number().min(0).max(1),
    lineColor: color,
    lineWidth: z.number().min(0).max(100),
    lineDash: z.array(z.number().min(0).max(100)).max(8),
    lineOpacity: z.number().min(0).max(1),
    pointColor: color,
    pointRadius: z.number().min(0).max(100),
    pointStrokeColor: color,
    textColor: color,
    textSize: z.number().min(1).max(100),
    textHaloColor: color,
    textHaloWidth: z.number().min(0).max(20),
  })
  .partial()
  .strict();

const position = z.array(z.number()).min(2).max(3);
const geometrySchema: z.ZodType = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Point"), coordinates: position }),
  z.object({ type: z.literal("MultiPoint"), coordinates: z.array(position) }),
  z.object({ type: z.literal("LineString"), coordinates: z.array(position).min(2) }),
  z.object({ type: z.literal("MultiLineString"), coordinates: z.array(z.array(position)) }),
  z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(position)) }),
  z.object({
    type: z.literal("MultiPolygon"),
    coordinates: z.array(z.array(z.array(position))),
  }),
]);

const id = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "Use letters, digits, - and _ only");

export const drawPropsSchema = z
  .object({
    id,
    label: z.string().max(200).optional(),
    note: z.string().max(2000).optional(),
    kind: z.literal("text").optional(),
    style: z
      .object({ light: drawStyleSchema.optional(), dark: drawStyleSchema.optional() })
      .optional(),
  })
  .strip();

export const drawFeatureSchema = z.object({
  type: z.literal("Feature"),
  id: z.union([z.string(), z.number()]).optional(),
  geometry: geometrySchema,
  properties: drawPropsSchema,
});

export const drawLayerSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  visible: z.boolean(),
  locked: z.boolean(),
  minzoom: z.number().min(0).max(24).optional(),
  maxzoom: z.number().min(0).max(24).optional(),
  style: z.object({ light: drawStyleSchema, dark: drawStyleSchema.optional() }),
  features: z.array(drawFeatureSchema).max(MAP_LIMITS.featuresPerMap),
});

/** A Mapbox style: only its outline here (the spec check is `validateStyle`). */
export const styleSchema = z
  .looseObject({
    version: z.literal(8),
    sources: z.record(z.string(), z.unknown()),
    layers: z.array(z.looseObject({ id: z.string(), type: z.string() })),
  })
  .transform((s) => s as unknown as StyleSpecification);

export const mapViewSchema = z.object({
  center: lngLat,
  zoom: z.number().min(0).max(24),
  pitch: z.number().min(0).max(85),
  bearing: z.number().min(-360).max(360),
});

export const mapDocSchema = z
  .object({
    schema: z.literal(1),
    template: z.enum(TEMPLATE_IDS),
    styles: z.object({ light: styleSchema, dark: styleSchema }),
    drawings: z.array(drawLayerSchema).max(MAP_LIMITS.drawLayers),
    view: mapViewSchema.optional(),
  })
  .transform((d) => d as MapDoc);

/** Reads a stored draft: throws a ZodError when it isn't a MapDoc. */
export const parseMapDoc = (value: unknown): MapDoc => mapDocSchema.parse(value);
