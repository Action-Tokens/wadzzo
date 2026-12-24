"use client";

import { Check, MapPinned } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

import { Button } from "@wadzzo/ui/poster/button";
import type { AgentBlock } from "@wadzzo/agent-contract";

import { useMapPick } from "../map-pick";
import { mapPageFor } from "../placement";

type PickOnMap = Extract<AgentBlock, { kind: "pick_on_map" }>;

/**
 * The assistant asks the person to tap places on the map (docs/assistant). "Tap the map" opens
 * the map if needed; the taps and "Use this" happen in the bar over the map (PickBar).
 */
export function PickOnMapCard({
  block,
  messageId,
  disabled,
}: {
  block: PickOnMap;
  messageId: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const picking = useMapPick((s) => s.active?.blockId === block.id);
  const answered = block.answered;

  const start = () => {
    useMapPick.getState().start(block.id, block.max, {
      messageId,
      question: block.question,
      trail: block.trail,
    });
    const map = mapPageFor(pathname ?? "");
    if (map) router.push(map);
  };

  return (
    <section className="border-primary/30 from-primary/10 via-card to-card rounded-xl border bg-linear-to-br p-3">
      <p className="mb-2 flex items-start gap-2 text-sm font-medium">
        <MapPinned className="text-primary mt-0.5 size-4 shrink-0" />
        {block.question}
      </p>
      {answered ? (
        <p className="text-success inline-flex items-center gap-1.5 text-xs font-medium">
          <Check className="size-3.5" />{" "}
          {answered.length === 1 ? "1 place picked" : `${answered.length} places picked`}
        </p>
      ) : picking ? (
        <p className="text-muted-foreground text-xs">Tap the map, then press “Use this”.</p>
      ) : (
        <Button size="lg" className="h-14 w-full text-base" onClick={start} disabled={disabled}>
          <MapPinned /> Tap the map
        </Button>
      )}
    </section>
  );
}

/**
 * Over the map while picking: the question, how many taps so far, Undo, Use this and Cancel.
 * "Use this" answers the card once, with the points as "lat,lng".
 */
export function PickBar({
  onAnswer,
}: {
  onAnswer: (answer: { messageId: string; blockId: string; labels: string[] }) => void;
}) {
  const active = useMapPick((s) => s.active);
  const points = useMapPick((s) => s.points);
  if (!active) return null;
  const { undo, cancel, finish } = useMapPick.getState();

  const use = () => {
    if (!active.messageId) return;
    const labels = finish().map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`);
    if (labels.length) onAnswer({ messageId: active.messageId, blockId: active.blockId, labels });
  };

  return (
    <div
      role="dialog"
      aria-label="Tap the map"
      className="bg-card/95 fixed inset-x-3 bottom-24 z-40 mx-auto max-w-md rounded-2xl border p-3 shadow-2xl lg:absolute lg:bottom-6"
    >
      <p className="text-sm font-medium">{active.question ?? "Tap the map"}</p>
      <p className="text-muted-foreground mt-0.5 text-xs">
        {points.length} of {active.max} tapped
        {points.length < active.max ? " · tap the map to add" : ""}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button className="h-12 flex-1 text-base" onClick={use} disabled={points.length === 0}>
          <Check /> Use this
        </Button>
        <Button variant="outline" className="h-12" onClick={undo} disabled={points.length === 0}>
          Undo
        </Button>
        <Button variant="ghost" className="h-12" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
