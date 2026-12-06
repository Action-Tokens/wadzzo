"use client";

import { ArrowRight, ChevronDown } from "lucide-react";
import { useState } from "react";

import type { ReviewGroup, ReviewItem } from "@wadzzo/map-style";
import { Checkbox } from "@wadzzo/ui/components/checkbox";
import { cn } from "@wadzzo/ui/lib/cn";

/** Lists with more edits than this start with their groups folded. */
const OPEN_ALL_UP_TO = 8;

function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="inline-block size-3 shrink-0 rounded-sm border border-black/15"
      style={{ background: color }}
    />
  );
}

/** "#aad → #0b1f3a", with swatches for colours. */
function Change({ item }: { item: ReviewItem }) {
  if (item.before === null && item.after === null) return null;
  return (
    <span className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-1 font-mono text-[11px]">
      {item.before !== null && (
        <span className="flex min-w-0 items-center gap-1">
          {item.colorBefore && <Swatch color={item.colorBefore} />}
          <span className="truncate">{item.before}</span>
        </span>
      )}
      <ArrowRight className="size-3 shrink-0" />
      <span className="text-foreground flex min-w-0 items-center gap-1">
        {item.colorAfter && <Swatch color={item.colorAfter} />}
        <span className="truncate">{item.after}</span>
      </span>
    </span>
  );
}

/**
 * Ask AI's proposed edits, grouped (Water, Roads, Basemap · Colours…): a group's box ticks or
 * unticks all of it, and each edit shows its value before and after. A layer's name selects it.
 */
export function EditReview({
  groups,
  keep,
  onKeep,
  onSelectLayer,
}: {
  groups: ReviewGroup[];
  keep: ReadonlySet<string>;
  onKeep: (next: Set<string>) => void;
  onSelectLayer: (layer: string) => void;
}) {
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(total <= OPEN_ALL_UP_TO ? groups.map((g) => g.id) : []),
  );

  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(keep);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onKeep(next);
  };

  return (
    <ul className="divide-y rounded-lg border">
      {groups.map((g) => {
        const ids = g.items.map((i) => i.id);
        const kept = ids.filter((id) => keep.has(id)).length;
        const state = kept === 0 ? false : kept === ids.length ? true : "indeterminate";
        const expanded = open.has(g.id);
        const colors = [...new Set(g.items.map((i) => i.colorAfter).filter(Boolean))].slice(0, 4);
        return (
          <li key={g.id}>
            <div className="flex items-center gap-2 px-2 py-1.5">
              <Checkbox
                aria-label={`Keep the ${g.title} changes`}
                checked={state}
                onCheckedChange={() => toggle(ids, state !== true)}
              />
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => {
                  const next = new Set(open);
                  if (expanded) next.delete(g.id);
                  else next.add(g.id);
                  setOpen(next);
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold"
              >
                <span className="truncate">{g.title}</span>
                <span className="text-muted-foreground font-normal">
                  {kept === ids.length ? ids.length : `${kept}/${ids.length}`}
                </span>
                <span className="ml-auto flex items-center gap-0.5">
                  {colors.map((c) => (
                    <Swatch key={c} color={c!} />
                  ))}
                </span>
                <ChevronDown
                  className={cn(
                    "text-muted-foreground size-3.5 shrink-0 transition-transform",
                    !expanded && "-rotate-90",
                  )}
                />
              </button>
            </div>
            {expanded && (
              <ul className="space-y-0.5 pr-2 pb-1.5 pl-7">
                {g.items.map((item) => (
                  <li key={item.id} className="flex items-start gap-2 rounded-md py-1">
                    <Checkbox
                      aria-label={`Keep: ${item.title}`}
                      className="mt-0.5"
                      checked={keep.has(item.id)}
                      onCheckedChange={(v) => toggle([item.id], v === true)}
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      {item.layer ? (
                        <button
                          type="button"
                          title="Select this layer"
                          onClick={() => onSelectLayer(item.layer!)}
                          className="block max-w-full truncate text-left text-xs hover:underline"
                        >
                          {item.title}
                        </button>
                      ) : (
                        <span className="block truncate text-xs">{item.title}</span>
                      )}
                      <Change item={item} />
                      {item.detail && (
                        <span className="text-muted-foreground block text-[11px]">
                          Changes {item.detail}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
