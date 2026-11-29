"use client";

import { Loader2 } from "lucide-react";
import type mapboxgl from "mapbox-gl";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";

import { Checkbox } from "@wadzzo/ui/components/checkbox";
import { Label } from "@wadzzo/ui/components/label";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { Textarea } from "@wadzzo/ui/poster/fields";

import { useS3Upload } from "~/ui/upload/use-s3-upload";
import { api } from "~/utils/api";

import type { EditorMap } from "./editor";
import { isDirty, useEditor } from "./state/editor-store";

const THUMB = { width: 640, height: 400 };

/** A 640×400 JPEG of what the map shows now (the canvas keeps its drawing buffer for this). */
export async function captureThumbnail(map: mapboxgl.Map): Promise<File | null> {
  const src = map.getCanvas();
  const out = document.createElement("canvas");
  out.width = THUMB.width;
  out.height = THUMB.height;
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  // Cover-crop the map into the thumbnail.
  const scale = Math.max(THUMB.width / src.width, THUMB.height / src.height);
  const w = THUMB.width / scale;
  const h = THUMB.height / scale;
  ctx.drawImage(
    src,
    (src.width - w) / 2,
    (src.height - h) / 2,
    w,
    h,
    0,
    0,
    THUMB.width,
    THUMB.height,
  );
  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/jpeg", 0.82));
  return blob ? new File([blob], "map-thumbnail.jpg", { type: "image/jpeg" }) : null;
}

type Step = "checking" | "ready" | "publishing";

/**
 * Publishing (docs/map-editor §8.7): save, check for style errors (they open the errors list and
 * stop here), then a note, "set as live" and a thumbnail of the current view.
 */
export function PublishDialog({
  map,
  mapInstance,
  open,
  defaultSetLive,
  saveNow,
  onOpenChange,
  onErrors,
}: {
  map: EditorMap;
  mapInstance: mapboxgl.Map | null;
  open: boolean;
  defaultSetLive: boolean;
  saveNow: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
  onErrors: () => void;
}) {
  const utils = api.useUtils();
  const [step, setStep] = useState<Step>("checking");
  const [note, setNote] = useState("");
  const [setLive, setSetLive] = useState(defaultSetLive);
  const [thumb, setThumb] = useState<{ file: File; url: string } | null>(null);
  const upload = useS3Upload("imageUploader");
  const publish = api.maps.custom.publish.useMutation();

  // Opening: save, validate on the server, then capture the thumbnail.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStep("checking");
    setNote("");
    setSetLive(defaultSetLive);
    void (async () => {
      await saveNow();
      const s = useEditor.getState();
      if (cancelled) return;
      if (isDirty(s) || s.saveState === "conflict" || s.saveState === "error") {
        toast.error("Save the map before publishing");
        onOpenChange(false);
        return;
      }
      const { errors } = await utils.maps.custom.validate.fetch({ id: map.id }, { staleTime: 0 });
      if (cancelled) return;
      if (errors.length) {
        useEditor.getState().setErrors(errors);
        toast.error(`Fix ${errors.length} style error${errors.length === 1 ? "" : "s"} first`);
        onOpenChange(false);
        onErrors();
        return;
      }
      const file = mapInstance ? await captureThumbnail(mapInstance) : null;
      if (cancelled) return;
      setThumb(file ? { file, url: URL.createObjectURL(file) } : null);
      setStep("ready");
    })().catch((e: unknown) => {
      toast.error(e instanceof Error ? e.message : "Couldn't check the map");
      onOpenChange(false);
    });
    return () => {
      cancelled = true;
    };
    // Runs once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => void (thumb && URL.revokeObjectURL(thumb.url)), [thumb]);

  const submit = async () => {
    setStep("publishing");
    try {
      const thumbnailUrl = thumb ? (await upload.upload(thumb.file)).url : undefined;
      const res = await publish.mutateAsync({
        id: map.id,
        note: note || undefined,
        setLive,
        thumbnailUrl,
      });
      toast.success(`Published v${res.version}${res.isLive ? " — it's live" : ""}`);
      await Promise.all([
        utils.maps.custom.get.invalidate({ id: map.id }),
        utils.maps.custom.list.invalidate(),
        utils.maps.custom.available.invalidate(),
        utils.maps.custom.versions.invalidate({ id: map.id }),
      ]);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't publish");
      setStep("ready");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => step !== "publishing" && onOpenChange(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Publish</DialogTitle>
          <DialogDescription>
            Version {map.publishedVersion + 1}. Everyone who sees this map gets it the next time
            they load it.
          </DialogDescription>
        </DialogHeader>
        {step === "checking" ? (
          <div className="text-muted-foreground flex items-center gap-2 py-8 text-sm">
            <Loader2 className="size-4 animate-spin" /> Saving and checking the map…
          </div>
        ) : (
          <div className="space-y-4">
            {thumb && (
              // eslint-disable-next-line @next/next/no-img-element -- a local blob preview
              <img
                src={thumb.url}
                alt="Thumbnail of the map"
                className="aspect-[8/5] w-full rounded-xl border object-cover"
              />
            )}
            <div className="space-y-1.5">
              <Label htmlFor="publish-note">What changed?</Label>
              <Textarea
                id="publish-note"
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Darker water, new festival zone"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={setLive} onCheckedChange={(v) => setSetLive(v === true)} />
              Set as the live map (the one viewers see first)
            </label>
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={step === "publishing"}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button disabled={step !== "ready"} onClick={() => void submit()}>
            {step === "publishing" && <Loader2 className="animate-spin" />}
            Publish
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
