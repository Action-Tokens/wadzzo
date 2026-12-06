"use client";

import { ChevronDown, ImageIcon, Layers, Palette, Plus, X } from "lucide-react";
import { useRef, useState } from "react";

import { MAX_PALETTE, paletteFromPixels } from "@wadzzo/map-style";
import { Checkbox } from "@wadzzo/ui/components/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/components/popover";
import { cn } from "@wadzzo/ui/lib/cn";

/**
 * Ask AI's inputs besides the words (Ask AI step 6): a mood to start from, a palette (picked or
 * taken from a picture) and the part of the map the request may change.
 */

/** One tap gives a complete request for a look. */
export const MOODS: { label: string; prompt: string }[] = [
  { label: "Calm", prompt: "Give the map a calm, minimal look: soft muted colours, quiet labels" },
  { label: "Bold", prompt: "Give the map a bold, colourful look with strong contrast" },
  { label: "Night", prompt: "Give the map a night look: deep navy land and water, glowing roads" },
  { label: "Vintage", prompt: "Give the map a vintage paper-map look: warm sepia tones" },
  { label: "Pastel", prompt: "Give the map a light pastel look: soft pinks, mints and creams" },
  {
    label: "High contrast",
    prompt: "Make the map high contrast and easy to read: clear roads and strong labels",
  },
];

export function MoodChips({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
        Start from a mood
      </p>
      <div className="flex flex-wrap gap-1.5">
        {MOODS.map((m) => (
          <button
            key={m.label}
            type="button"
            title={m.prompt}
            onClick={() => onPick(m.prompt)}
            className="hover:bg-foreground/5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Longest side an image is shrunk to before reading its colours (plenty for a palette). */
const SAMPLE_PX = 96;

/** A picture's main colours, read in the browser (nothing is uploaded). */
async function paletteFromImage(file: File): Promise<string[]> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, SAMPLE_PX / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k));
  const h = Math.max(1, Math.round(bitmap.height * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return paletteFromPixels(ctx.getImageData(0, 0, w, h).data);
}

/** Up to MAX_PALETTE colours: picked one by one, or from a picture; each can be removed. */
export function PaletteInput({
  palette,
  onChange,
  disabled = false,
}: {
  palette: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const pick = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = palette.length >= MAX_PALETTE;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        <Palette className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        {palette.map((c, i) => (
          <button
            key={`${c}-${i}`}
            type="button"
            disabled={disabled}
            title={`Remove ${c}`}
            aria-label={`Remove ${c} from the palette`}
            onClick={() => onChange(palette.filter((_, j) => j !== i))}
            className="group relative size-5 rounded border border-black/15"
            style={{ background: c }}
          >
            <X className="absolute inset-0 m-auto hidden size-3 text-white drop-shadow group-hover:block" />
          </button>
        ))}
        {!full && (
          <button
            type="button"
            disabled={disabled}
            aria-label="Add a colour"
            title="Add a colour"
            onClick={() => pick.current?.click()}
            className="hover:bg-foreground/5 grid size-5 place-items-center rounded border border-dashed"
          >
            <Plus className="size-3" />
          </button>
        )}
        <button
          type="button"
          disabled={disabled || reading}
          title="Take the colours from a picture"
          onClick={() => file.current?.click()}
          className="hover:bg-foreground/5 text-muted-foreground ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold"
        >
          <ImageIcon className="size-3.5" />
          {reading ? "Reading…" : "From image"}
        </button>
        {palette.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange([])}
            className="text-muted-foreground hover:text-foreground text-[11px]"
          >
            Clear
          </button>
        )}
      </div>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      <input
        ref={pick}
        type="color"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        // A change event fires once the picker closes on a colour.
        onChange={(e) => {
          if (!full) onChange([...palette, e.target.value.toLowerCase()]);
        }}
      />
      <input
        ref={file}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setError(null);
          setReading(true);
          try {
            const colours = await paletteFromImage(f);
            if (colours.length) onChange(colours);
            else setError("Couldn't find colours in that picture.");
          } catch {
            setError("Couldn't read that picture.");
          } finally {
            setReading(false);
          }
        }}
      />
    </div>
  );
}

/** "Whole map" or some of the map's groups (layer groups, basemap options, map settings). */
export function ScopePicker({
  groups,
  scope,
  onChange,
  disabled,
}: {
  groups: string[];
  scope: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const label = !scope.length
    ? "Whole map"
    : scope.length === 1
      ? scope[0]
      : `${scope.length} parts of the map`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`What may change: ${label}`}
          className={cn(
            "hover:bg-foreground/5 flex min-w-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold",
            scope.length > 0 && "border-primary text-primary",
          )}
        >
          <Layers className="size-3.5 shrink-0" />
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-64 p-2">
        <p className="px-1 pb-1 text-xs font-semibold">What may change</p>
        <label className="hover:bg-foreground/5 flex items-center gap-2 rounded px-1 py-1 text-xs">
          <Checkbox checked={!scope.length} onCheckedChange={() => onChange([])} />
          Whole map
        </label>
        <div className="max-h-64 overflow-y-auto border-t pt-1">
          {groups.map((g) => (
            <label
              key={g}
              className="hover:bg-foreground/5 flex items-center gap-2 rounded px-1 py-1 text-xs"
            >
              <Checkbox
                checked={scope.includes(g)}
                onCheckedChange={(on) =>
                  onChange(on === true ? [...scope, g] : scope.filter((x) => x !== g))
                }
              />
              <span className="truncate">{g}</span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
