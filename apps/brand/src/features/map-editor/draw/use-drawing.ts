"use client";

import type mapboxgl from "mapbox-gl";
import { useEffect, useMemo, useRef } from "react";
import toast from "react-hot-toast";
import type { TerraDraw } from "terra-draw";

import {
  countFeatures,
  drawId,
  MAP_LIMITS,
  newDrawLayer,
  type DrawFeature,
  type DrawLayer,
} from "@wadzzo/map-style";

import { useEditor, type DrawTool } from "../state/editor-store";
import {
  createTerraDraw,
  featureLook,
  loadLayer,
  readLayer,
  restyle,
  terraMode,
  type LookFn,
} from "./terra";

const DRAWING_TOOLS: ReadonlySet<DrawTool> = new Set([
  "point",
  "linestring",
  "polygon",
  "rectangle",
  "circle",
  "freehand",
  "text",
]);
const COMMIT_MS = 200;

const sameFeatures = (a: readonly DrawFeature[], b: readonly DrawFeature[]) =>
  a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

/** The draw layer being edited, if it can be (visible and not locked). */
export function useEditableLayer(): DrawLayer | null {
  return useEditor((s) => {
    const l = s.doc?.drawings.find((x) => x.id === s.drawLayerId);
    return l && l.visible && !l.locked ? l : null;
  });
}

export type DrawingApi = {
  deleteSelection: () => void;
  duplicateSelection: () => void;
};

/**
 * Runs terra-draw on the editor map for the selected draw layer (docs/map-editor §8.5) and keeps
 * it and the doc in step: terra-draw → doc after each finished change (debounced), doc → terra-draw
 * when the layer changes for another reason (undo, the panels, an import).
 */
export function useDrawing(map: mapboxgl.Map | null): DrawingApi {
  const layer = useEditableLayer();
  const layerId = layer?.id ?? null;
  const theme = useEditor((s) => s.theme);
  const tool = useEditor((s) => s.tool);
  const selection = useEditor((s) => s.selection);

  const draw = useRef<TerraDraw | null>(null);
  const loaded = useRef<{ layerId: string; features: DrawFeature[]; refused: Set<string> } | null>(
    null,
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const look = useRef<LookFn>(() => featureLook(undefined, "light", undefined));
  look.current = (id) => featureLook(layer ?? undefined, theme, id);

  /** terra-draw → doc, now. */
  const commit = useMemo(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const d = draw.current;
      const l = loaded.current;
      const s = useEditor.getState();
      const current = s.doc?.drawings.find((x) => x.id === l?.layerId);
      if (!d || !l || !current || !s.doc) return;
      const features = readLayer(d, current, l.refused);
      if (sameFeatures(features, current.features)) return;
      const total = countFeatures(s.doc) - current.features.length + features.length;
      if (total > MAP_LIMITS.featuresPerMap) {
        toast.error(`A map can have up to ${MAP_LIMITS.featuresPerMap.toLocaleString()} drawings.`);
        l.refused = loadLayer(d, current);
        l.features = current.features;
        return;
      }
      s.apply((doc) => {
        const target = doc.drawings.find((x) => x.id === l.layerId);
        if (target) target.features = features;
      });
      l.features =
        useEditor.getState().doc?.drawings.find((x) => x.id === l.layerId)?.features ?? [];
    },
    [],
  );

  // One terra-draw per map.
  useEffect(() => {
    // On a remount (Fast Refresh) this can run with the map that was just removed, before the
    // new one arrives; a removed map has no canvas.
    if (!map || !(map.getCanvas() as HTMLCanvasElement | undefined)) return;
    const d = createTerraDraw(map, (id) => look.current(id));
    draw.current = d;
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(commit, COMMIT_MS);
    };
    d.on("change", schedule);
    d.on("finish", (id, ctx) => {
      schedule();
      const l = loaded.current;
      if (!l || typeof id !== "string") return;
      // A new shape: select it in the panels (text goes straight to its label field).
      if (ctx.action === "draw") {
        commit();
        useEditor.getState().select({ kind: "feature", id: l.layerId, featureId: id });
      }
    });
    d.on("select", (id) => {
      const l = loaded.current;
      if (l && typeof id === "string")
        useEditor.getState().select({ kind: "feature", id: l.layerId, featureId: id });
    });
    d.on("deselect", () => {
      const s = useEditor.getState();
      if (s.selection.kind === "feature") s.select({ kind: "drawLayer", id: s.selection.id });
    });
    return () => {
      commit();
      try {
        d.stop();
      } catch {
        // The map may already be gone.
      }
      draw.current = null;
      loaded.current = null;
    };
  }, [map, commit]);

  // The layer to edit (and its features when they change outside terra-draw).
  useEffect(() => {
    const d = draw.current;
    if (!d) return;
    if (!layer) {
      if (loaded.current) {
        commit();
        d.clear();
        loaded.current = null;
      }
      return;
    }
    if (loaded.current?.layerId === layer.id && loaded.current.features === layer.features) return;
    if (loaded.current && loaded.current.layerId !== layer.id) commit();
    // Our own commits update `features` first, so only outside changes reload.
    const refused = loadLayer(d, layer);
    loaded.current = { layerId: layer.id, features: layer.features, refused };
  }, [layer, commit, map]);

  // Looks follow the layer's style, overrides and the theme.
  useEffect(() => {
    if (draw.current && layer) restyle(draw.current, (id) => look.current(id));
  }, [layer?.style, layer?.features, theme, layer]);

  // The tool: a drawing tool with no layer to draw on makes one.
  useEffect(() => {
    const d = draw.current;
    if (!d) return;
    const s = useEditor.getState();
    if (DRAWING_TOOLS.has(tool) && !layerId) {
      const picked = s.doc?.drawings.find((x) => x.id === s.drawLayerId);
      if (picked?.locked) {
        toast.error(`Unlock "${picked.name}" to draw on it.`);
        s.setTool("select");
        return;
      }
      if (picked && !picked.visible) {
        s.apply((doc) => {
          const t = doc.drawings.find((x) => x.id === picked.id);
          if (t) t.visible = true;
        });
        return;
      }
      if (s.doc && s.doc.drawings.length >= MAP_LIMITS.drawLayers) {
        toast.error(`A map can have up to ${MAP_LIMITS.drawLayers} drawing layers.`);
        s.setTool("select");
        return;
      }
      const fresh = s.doc ? newDrawLayer(s.doc) : null;
      if (!fresh) return;
      s.apply((doc) => {
        doc.drawings.push(fresh);
      });
      s.select({ kind: "drawLayer", id: fresh.id });
      return;
    }
    try {
      d.setMode(layerId ? terraMode(tool) : "static");
    } catch {
      d.setMode("static");
    }
  }, [tool, layerId, map]);

  // Selecting a feature in the panels selects it on the map.
  const featureId = selection.kind === "feature" ? selection.featureId : null;
  useEffect(() => {
    const d = draw.current;
    if (!d || !featureId || !layerId || tool !== "select") return;
    if (d.getMode() !== "select") return;
    try {
      if (d.hasFeature(featureId)) d.selectFeature(featureId);
    } catch {
      // Already selected or not selectable.
    }
  }, [featureId, layerId, tool]);

  return useMemo<DrawingApi>(
    () => ({
      deleteSelection: () => {
        const s = useEditor.getState();
        if (s.selection.kind !== "feature") return;
        const { id: lid, featureId: fid } = s.selection;
        commit();
        s.apply((doc) => {
          const l = doc.drawings.find((x) => x.id === lid);
          if (l) l.features = l.features.filter((f) => f.properties.id !== fid);
        });
        s.select({ kind: "drawLayer", id: lid });
      },
      duplicateSelection: () => {
        const s = useEditor.getState();
        if (s.selection.kind !== "feature") return;
        const { id: lid, featureId: fid } = s.selection;
        commit();
        const copy = s.doc?.drawings
          .find((x) => x.id === lid)
          ?.features.find((f) => f.properties.id === fid);
        if (!copy) return;
        const id = drawId("f");
        const shifted = structuredClone(copy);
        // A little to the right and down so the copy is visible.
        const nudge = (c: unknown): unknown =>
          Array.isArray(c) && typeof c[0] === "number"
            ? [c[0] + 0.0002, (c[1] as number) - 0.0002]
            : Array.isArray(c)
              ? c.map(nudge)
              : c;
        if ("coordinates" in shifted.geometry)
          (shifted.geometry as { coordinates: unknown }).coordinates = nudge(
            shifted.geometry.coordinates,
          );
        shifted.properties.id = id;
        s.apply((doc) => {
          doc.drawings.find((x) => x.id === lid)?.features.push(shifted);
        });
        s.select({ kind: "feature", id: lid, featureId: id });
      },
    }),
    [commit],
  );
}
