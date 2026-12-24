"use client";

import { Download, ImagePlus, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";

import type { HuntChanges, HuntDraft } from "@wadzzo/agent-contract";
import { MAX_CLUE, MAX_HUNT_TITLE } from "@wadzzo/schemas/hunt";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { Input } from "@wadzzo/ui/poster/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Textarea } from "@wadzzo/ui/poster/textarea";

import { paperJpeg } from "~/features/hunts/paper-canvas";
import { PlayerLimit } from "~/features/hunts/player-limit";
import { PuzzlePreview } from "~/features/hunts/puzzle-preview";
import { Dropzone } from "~/ui/upload/dropzone";
import { useHuntBrand } from "~/features/hunts/hunt-brand";
import { api } from "~/utils/api";

import { useAgentMap } from "../agent-map";
import { huntCardPicture, localDay, type HuntCardDraft } from "./hunt-card";

/**
 * A hunt the assistant prepared (docs/assistant): its name, each spot with the clue fans read
 * (both editable) and a cover picture to add. The places stay where the brand tapped them.
 */
export function HuntFields({
  hunt,
  value,
  onChange,
  disabled,
  created,
}: {
  hunt: HuntDraft;
  value: HuntCardDraft;
  onChange: (d: HuntCardDraft) => void;
  disabled: boolean;
  /** Made: the map shows it as the real hunt, not a preview. */
  created: boolean;
}) {
  // The map's pieces show the cover as it is on the card, faded until the hunt is made.
  const setHunt = useAgentMap((s) => s.setHunt);
  useEffect(
    () => setHunt({ cover: value.coverImage, preview: !created }),
    [value.coverImage, created, setHunt],
  );
  const setSpot = (i: number, clue: string) =>
    onChange({ ...value, spots: value.spots.map((s, j) => (j === i ? { ...s, clue } : s)) });

  return (
    <div className="space-y-3 px-3 pt-2">
      <label className="block space-y-1">
        <span className="text-muted-foreground text-xs">Hunt title (on the map)</span>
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

      <HuntRewardField
        value={value.reward}
        onChange={(reward) => onChange({ ...value, reward })}
        disabled={disabled}
      />

      <PlayerLimit
        id="chat-hunt-players"
        value={value.maxPlayers}
        onChange={(maxPlayers) => onChange({ ...value, maxPlayers })}
        disabled={disabled}
      />

      <DownloadPaperMap hunt={hunt} value={value} />
    </div>
  );
}

/**
 * What fans win for finishing (the hunt maker's Reward step, docs/hunts): nothing, or one of the
 * brand's store items and how many fans can claim it. A brand-new item is made in the hunt maker.
 */
function HuntRewardField({
  value,
  onChange,
  disabled,
}: {
  value: HuntCardDraft["reward"];
  onChange: (r: HuntCardDraft["reward"]) => void;
  disabled: boolean;
}) {
  // The acting brand's items when an admin chats for a brand on Admin › All maps.
  const brand = useHuntBrand();
  const assets = api.maps.hunt.rewardItems.useQuery(brand ? { creatorId: brand.id } : undefined);
  const items = assets.data ?? [];
  // Copies the item may ever have (null = no cap): no more fans than that can claim it.
  const copies = (value && items.find((a) => a.id === value.assetId)?.limit) ?? null;
  const most = Math.min(100_000, copies ?? 100_000);
  const choices = [
    { id: "none", label: "No reward", on: !value },
    { id: "store", label: "A store item", on: Boolean(value) },
  ] as const;
  return (
    <div className="space-y-2">
      <span className="text-muted-foreground block text-xs">Reward for finishing</span>
      <div role="radiogroup" aria-label="Reward for finishing" className="flex gap-2">
        {choices.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={c.on}
            disabled={disabled}
            onClick={() =>
              onChange(c.id === "none" ? null : (value ?? { assetId: null, limit: 100 }))
            }
            className={cn(
              "flex-1 rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-60",
              c.on
                ? "border-primary bg-primary/5"
                : "border-foreground/10 hover:border-foreground/25",
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      {value &&
        (!assets.isLoading && !items.length ? (
          <p className="text-muted-foreground text-xs">
            You have no store items yet. Choose <strong>No reward</strong> for now and add one in
            the hunt maker after creating, or{" "}
            <Link href="/stores" className="underline">
              make one in Stores
            </Link>
            .
          </p>
        ) : (
          <div className="flex gap-2">
            <Select
              value={value.assetId == null ? "" : String(value.assetId)}
              disabled={disabled}
              onValueChange={(v) => {
                const cap = items.find((a) => a.id === Number(v))?.limit ?? null;
                onChange({
                  assetId: Number(v),
                  limit: cap == null ? value.limit : Math.min(value.limit, cap),
                });
              }}
            >
              <SelectTrigger aria-label="Reward item" className="min-w-0 flex-1">
                <SelectValue placeholder="Pick an item" />
              </SelectTrigger>
              <SelectContent>
                {items.map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex shrink-0 items-center gap-1.5 text-xs">
              <Input
                type="number"
                aria-label="How many fans can claim it"
                title={copies == null ? undefined : `This item has ${copies} copies`}
                min={1}
                max={most}
                disabled={disabled}
                value={value.limit}
                onChange={(e) =>
                  onChange({
                    ...value,
                    limit: Math.min(most, Math.max(1, Math.floor(Number(e.target.value)) || 1)),
                  })
                }
                className="w-20"
              />
              fans
            </label>
          </div>
        ))}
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

/**
 * A change to one of the brand's hunts: only what changes, editable (name, clue of each spot
 * named, end date). The places and the rest of the hunt stay as they are.
 */
export function HuntChangeFields({
  value,
  onChange,
  disabled,
}: {
  value: HuntChanges;
  onChange: (c: HuntChanges) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-3 px-3 pt-2">
      {value.title !== undefined && (
        <label className="block space-y-1">
          <span className="text-muted-foreground text-xs">New title (on the map)</span>
          <Input
            value={value.title}
            maxLength={MAX_HUNT_TITLE}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, title: e.target.value })}
          />
        </label>
      )}
      {value.clues?.map((c, i) => (
        <label key={c.spot} className="block space-y-1">
          <span className="text-muted-foreground text-xs">New clue for spot {c.spot}</span>
          <Textarea
            value={c.clue}
            maxLength={MAX_CLUE}
            rows={2}
            disabled={disabled}
            className="min-h-0 text-sm"
            onChange={(e) =>
              onChange({
                ...value,
                clues: value.clues!.map((x, j) => (j === i ? { ...x, clue: e.target.value } : x)),
              })
            }
          />
        </label>
      ))}
      {value.endDate !== undefined && (
        <label className="block space-y-1">
          <span className="text-muted-foreground text-xs">Ends on</span>
          <Input
            type="date"
            value={localDay(value.endDate)}
            disabled={disabled}
            onChange={(e) =>
              e.target.value &&
              onChange({
                ...value,
                // Through that whole day, where the brand is.
                endDate: new Date(`${e.target.value}T23:59:59.999`).toISOString(),
              })
            }
          />
        </label>
      )}
    </div>
  );
}
