import {
  Box,
  Building2,
  Bus,
  Circle,
  Cloud,
  Flame,
  Image as ImageIcon,
  Landmark,
  MapPin,
  Mountain,
  PaintBucket,
  Signpost,
  Spline,
  Square,
  Type,
  Waves,
  type LucideIcon,
  Route,
  Flag,
} from "lucide-react";

import type { StandardComponent } from "@wadzzo/map-style";

/** The icon for a style layer of this type in the Layers list. */
export const LAYER_TYPE_ICON: Record<string, LucideIcon> = {
  fill: Square,
  line: Spline,
  symbol: Type,
  circle: Circle,
  "fill-extrusion": Box,
  model: Building2,
  raster: ImageIcon,
  "raster-particle": ImageIcon,
  heatmap: Flame,
  hillshade: Mountain,
  background: PaintBucket,
  sky: Cloud,
};

export const LAYER_TYPE_LABEL: Record<string, string> = {
  fill: "Fill",
  line: "Line",
  symbol: "Symbol",
  circle: "Circle",
  "fill-extrusion": "Fill extrusion",
  model: "Model",
  raster: "Raster",
  "raster-particle": "Raster particles",
  heatmap: "Heatmap",
  hillshade: "Hillshade",
  background: "Background",
  sky: "Sky",
  slot: "Slot",
};

/** Icons for the basemap's parts (Studio's component rows). */
export const COMPONENT_ICON: Record<StandardComponent["icon"], LucideIcon> = {
  labels: Signpost,
  landmark: Landmark,
  transit: Bus,
  poi: MapPin,
  buildings: Building2,
  boundaries: Flag,
  roads: Route,
  land: Waves,
};
