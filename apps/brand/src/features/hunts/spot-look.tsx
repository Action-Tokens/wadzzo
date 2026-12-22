"use client";

import { useState } from "react";
import toast from "react-hot-toast";

import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";

import { PinLookEditor, usePinLookMarker } from "~/features/pins/look/pin-look-section";

import { useHuntMaker, type DraftSpot } from "./maker-store";

/**
 * How a spot's pin is drawn on the map (docs/hunts): the same Pin look as any pin, so a built-in
 * shape or one of the brand's own from Pin shapes, with a picture and colour.
 */
export function SpotLook({
  spot,
  position,
  creatorId,
}: {
  spot: DraftSpot;
  position: number;
  creatorId?: string;
}) {
  const [open, setOpen] = useState(false);
  const { editSpot, lookForAll } = useHuntMaker.getState();
  const many = useHuntMaker((s) => s.draft.spots.length > 1);
  // Spots never collect themselves: fans take them in the camera view.
  const shown = { autoCollect: false, pinImage: spot.image, creatorId };
  const { marker } = usePinLookMarker(spot.look, shown);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="bg-surface-2 hover:border-line-bright flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left"
      >
        <span aria-hidden className="shrink-0">
          {marker}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Pin look</span>
          <span className="text-muted-foreground block text-xs">
            Shape, picture and colour on the map
          </span>
        </span>
        <span className="text-xs font-semibold">Change</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Pin look of spot {position}</DialogTitle>
            <DialogDescription>
              How this spot shows on the map. In the camera view it is a puzzle piece.
            </DialogDescription>
          </DialogHeader>
          <PinLookEditor
            compact
            {...shown}
            value={spot.look}
            onChange={(look) => editSpot(spot.key, { look })}
          />
          <DialogFooter>
            {many && (
              <Button
                variant="outline"
                onClick={() => {
                  lookForAll(spot.look);
                  toast.success("Every spot has this look now");
                }}
              >
                Use for every spot
              </Button>
            )}
            <Button onClick={() => setOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
