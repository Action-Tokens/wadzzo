"use client";

import { ListChecks, Plus } from "lucide-react";
import { useState } from "react";

import type { MapStylePlan, MapStylePlanPart } from "@wadzzo/agent-contract";
import { Checkbox } from "@wadzzo/ui/components/checkbox";
import { cn } from "@wadzzo/ui/lib/cn";

/** Most parts a plan may have (the server's limit too). */
const MAX_PARTS = 8;

/**
 * Ask AI's plan for a large request, before any edits are made: the parts it splits into. Parts
 * can be left out, reworded or added; "Make these changes" runs the plan as it is then.
 */
export function PlanCard({
  prompt,
  plan,
  onRun,
  onCancel,
}: {
  prompt: string;
  plan: MapStylePlan;
  onRun: (plan: MapStylePlan) => void;
  onCancel: () => void;
}) {
  const [parts, setParts] = useState<(MapStylePlanPart & { on: boolean })[]>(() =>
    plan.parts.map((p) => ({ ...p, on: true })),
  );
  const [extra, setExtra] = useState("");
  const chosen = parts.filter((p) => p.on && p.instruction.trim());

  const update = (id: string, change: Partial<MapStylePlanPart & { on: boolean }>) =>
    setParts((ps) => ps.map((p) => (p.id === id ? { ...p, ...change } : p)));

  const add = () => {
    const text = extra.trim();
    if (!text || parts.length >= MAX_PARTS) return;
    const title = text.split(/\s+/).slice(0, 3).join(" ");
    // No groups: the part sees the whole map.
    setParts((ps) => [
      ...ps,
      { id: `u${Date.now()}`, title, instruction: text, groups: [], on: true },
    ]);
    setExtra("");
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1 rounded-lg border p-3">
        <p className="text-xs font-semibold">“{prompt}”</p>
        {plan.summary && <p className="text-sm leading-relaxed">{plan.summary}</p>}
      </div>
      <div className="flex items-center gap-1.5 text-[11px]">
        <ListChecks className="text-primary size-3.5" />
        <span className="text-muted-foreground font-semibold tracking-wide uppercase">
          The plan · {chosen.length} part{chosen.length === 1 ? "" : "s"}
        </span>
      </div>
      <p className="text-muted-foreground text-[11px] leading-snug">
        Each part is worked out on its own, at the same time. Untick, reword or add parts, then make
        the changes. You&apos;ll still review them on the map before anything is applied.
      </p>
      <ul className="space-y-1.5">
        {parts.map((p) => (
          <li key={p.id} className={cn("space-y-1.5 rounded-lg border p-2", !p.on && "opacity-50")}>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <Checkbox
                checked={p.on}
                onCheckedChange={(v) => update(p.id, { on: v === true })}
                aria-label={`Include ${p.title}`}
              />
              <span className="min-w-0 flex-1 truncate">{p.title}</span>
            </label>
            <textarea
              aria-label={`What to do for ${p.title}`}
              value={p.instruction}
              disabled={!p.on}
              maxLength={600}
              rows={2}
              onChange={(e) => update(p.id, { instruction: e.target.value })}
              className="bg-surface-2 focus:border-primary w-full resize-none rounded-md border border-transparent p-1.5 text-[11px] leading-snug focus:outline-none"
            />
            {p.groups.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {p.groups.map((g) => (
                  <span
                    key={g}
                    className="bg-foreground/5 text-muted-foreground rounded px-1.5 py-0.5 text-[10px]"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {parts.length < MAX_PARTS && (
        <div className="flex gap-1.5">
          <input
            aria-label="Add a part"
            value={extra}
            maxLength={600}
            placeholder="Add a part, e.g. keep parks bright green"
            onChange={(e) => setExtra(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            className="bg-surface-2 focus:border-primary min-w-0 flex-1 rounded-md border border-transparent px-2 py-1 text-[11px] focus:outline-none"
          />
          <button
            type="button"
            aria-label="Add part"
            disabled={!extra.trim()}
            onClick={add}
            className="hover:bg-foreground/5 grid size-7 place-items-center rounded-md border disabled:opacity-40"
          >
            <Plus className="size-3.5" />
          </button>
        </div>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!chosen.length}
          onClick={() =>
            onRun({
              summary: plan.summary,
              parts: chosen.map(({ on: _on, ...p }) => ({
                ...p,
                instruction: p.instruction.trim(),
              })),
            })
          }
          className="bg-primary text-primary-foreground flex-1 rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          Make these changes
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="hover:bg-foreground/5 rounded-md border px-3 py-1.5 text-xs font-semibold"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
