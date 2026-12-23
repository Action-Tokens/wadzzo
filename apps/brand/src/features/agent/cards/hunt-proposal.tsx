"use client";

import { ArrowRight, Download, ImagePlus, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import toast from "react-hot-toast";

import type { HuntDraft } from "@wadzzo/agent-contract";
import { MAX_CLUE, MAX_HUNT_TITLE } from "@wadzzo/schemas/hunt";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button, buttonVariants } from "@wadzzo/ui/poster/button";
import { Input } from "@wadzzo/ui/poster/input";
import { Textarea } from "@wadzzo/ui/poster/textarea";

import { paperJpeg } from "~/features/hunts/paper-canvas";
import { PuzzlePreview } from "~/features/hunts/puzzle-preview";
import { useMapFormCard } from "~/features/pins/map-form-card";
import { Dropzone } from "~/ui/upload/dropzone";

import { huntCardPicture, type HuntCardDraft } from "./hunt-card";

/**
 * A hunt the assistant prepared (docs/assistant): its name, each spot with the clue fans read
 * (both editable) and a cover picture to add. The places stay where the brand tapped them.
 */
export function HuntFields({
  hunt,
  value,
  onChange,
  disabled,
}: {
  hunt: HuntDraft;
  value: HuntCardDraft;
  onChange: (d: HuntCardDraft) => void;
  disabled: boolean;
}) {
  const setSpot = (i: number, clue: string) =>
    onChange({ ...value, spots: value.spots.map((s, j) => (j === i ? { ...s, clue } : s)) });

  return (
    <div className="space-y-3 px-3 pt-2">
      <label className="block space-y-1">
        <span className="text-muted-foreground text-xs">Hunt name (on the map)</span>
        <Input
          value={value.title}
          maxLength={MAX_HUNT_TITLE}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, title: e.target.value })}
        />
      </label>

      <ol className="space-y-2">
        <li className="text-muted-foreground flex items-center gap-2 text-xs">
          <span className="bg-muted text-foreground grid size-5 place-items-center rounded-full text-[10px] font-semibold">
            S
          </span>
          Fans start here
        </li>
        {value.spots.map((s, i) => (
          <li key={i} className="space-y-1">
            <span className="flex items-center gap-2 text-xs font-medium">
              <span className="bg-primary text-primary-foreground grid size-5 place-items-center rounded-full text-[10px] font-semibold">
                {i + 1}
              </span>
              {s.title}
              {i === hunt.spots.length - 1 && (
                <span className="text-muted-foreground font-normal">· the end</span>
              )}
            </span>
            <Textarea
              aria-label={`Clue for spot ${i + 1}`}
              value={s.clue}
              maxLength={MAX_CLUE}
              rows={2}
              disabled={disabled}
              onChange={(e) => setSpot(i, e.target.value)}
              className="min-h-0 text-sm"
            />
          </li>
        ))}
      </ol>

      <div className="space-y-1">
        <span className="text-muted-foreground block text-xs">
          Cover picture: fans put it together as a puzzle, one piece per spot
        </span>
        {value.coverImage ? (
          <div className="relative">
            <PuzzlePreview cover={value.coverImage} pieces={hunt.spots.length} />
            {!disabled && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="bg-card absolute top-2 right-2 size-8"
                aria-label="Remove the cover picture"
                onClick={() => onChange({ ...value, coverImage: null })}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        ) : (
          <Dropzone
            endpoint="imageUploader"
            shape="button"
            icon={<ImagePlus className="size-4" />}
            label="Add a cover picture"
            disabled={disabled}
            value={undefined}
            onChange={(url) => url && onChange({ ...value, coverImage: url })}
          />
        )}
      </div>

      <DownloadPaperMap hunt={hunt} value={value} />
    </div>
  );
}

/** Saves the paper map fans get (as drawn now, with the name on the card) as a picture. */
function DownloadPaperMap({ hunt, value }: { hunt: HuntDraft; value: HuntCardDraft }) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const file = await paperJpeg(huntCardPicture(hunt, value));
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${value.title.trim() || "hunt"} map.jpg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error("Couldn't draw the map");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => void download()}
      disabled={busy || !value.title.trim()}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Download />} Download the paper map
    </Button>
  );
}

/** After it is made: open the hunt in the hunt maker (on the map, without leaving it). */
export function OpenHunt({ id }: { id: string }) {
  const pathname = usePathname();
  return (
    <Link
      href={`/pins?hunt=${id}`}
      onClick={(e) => {
        // Already on the map: it read its address when it opened, so open the maker here.
        if (pathname === "/pins") {
          e.preventDefault();
          useMapFormCard.getState().open({ kind: "hunt", id });
        }
      }}
      className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
    >
      See it in the hunt maker <ArrowRight />
    </Link>
  );
}
