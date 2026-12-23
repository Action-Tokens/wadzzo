"use client";

import { Layers } from "lucide-react";

import { LayerBadge } from "@wadzzo/ui/patterns/layer-icon";

import { useBrandLayers, useSelectedLayer } from "~/features/pins/layers/selected-layer";

/** The layer the brand is working in (docs/layers), or Regular drops: what the assistant uses. */
export function useWorkingLayer(creatorId?: string) {
  const id = useSelectedLayer((s) => s.id);
  const layers = useBrandLayers(creatorId);
  return id ? (layers.data?.find((l) => l.id === id) ?? null) : null;
}

/** A small chip under the assistant's title: "Working in Food stalls" / "Working in Regular drops". */
export function WorkingIn({ creatorId }: { creatorId?: string }) {
  const layer = useWorkingLayer(creatorId);
  return (
    <p
      className="text-muted-foreground flex items-center gap-1 truncate text-[11px]"
      title="New pins, hotspots and hunts go here. Change it with the layer picker on the map."
    >
      {layer ? (
        <LayerBadge icon={layer.icon} color={layer.color} size={14} />
      ) : (
        <Layers className="text-primary size-3 shrink-0" />
      )}
      Working in{" "}
      <span className="text-foreground truncate font-medium">{layer?.name ?? "Regular drops"}</span>
    </p>
  );
}
