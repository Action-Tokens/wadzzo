"use client";

import { Check, Ruler } from "lucide-react";

import { platformBranding } from "@wadzzo/platform/branding";
import { saveUnitsChoice, type DistanceUnits } from "@wadzzo/platform/units";
import { cn } from "@wadzzo/ui/lib/cn";

import { useDistanceUnits } from "~/lib/use-distance-units";

const OPTIONS: { id: DistanceUnits; label: string; sample: string }[] = [
  { id: "imperial", label: "Feet & miles", sample: "250 ft · 1.2 mi" },
  { id: "metric", label: "Meters & km", sample: "75 m · 1.9 km" },
];

/**
 * Settings → Preferences: distance units, shared with the AR app and the marketplace (a cookie,
 * see `@wadzzo/platform/units`). Saving reloads so every distance in the portal switches.
 */
export function PreferencesTab() {
  const units = useDistanceUnits();
  const choose = (id: DistanceUnits) => {
    if (id === units) return;
    saveUnitsChoice(id);
    window.location.reload();
  };

  return (
    <div className="bg-card border-foreground/10 space-y-4 rounded-[1.4rem] border-2 p-4 sm:p-5">
      <div>
        <h3 className="flex items-center gap-2 font-bold">
          <Ruler className="size-4" /> Distance units
        </h3>
        <p className="text-muted-foreground mt-1 text-sm">
          How distances, pin radii, trails and map measurements read. Shared with the{" "}
          {platformBranding.name} AR app and marketplace in this browser.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Distance units">
        {OPTIONS.map((o) => {
          const on = units === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => choose(o.id)}
              className={cn(
                "flex items-center justify-between gap-3 rounded-xl border-2 p-3 text-left transition-colors",
                on
                  ? "border-primary bg-primary/10"
                  : "border-foreground/10 hover:border-foreground/25",
              )}
            >
              <span>
                <span className="block font-bold">{o.label}</span>
                <span className="text-muted-foreground block text-sm">{o.sample}</span>
              </span>
              {on && <Check className="text-primary size-5 shrink-0" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
