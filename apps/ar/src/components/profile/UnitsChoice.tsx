"use client";

import { Ruler } from "lucide-react";
import { useSyncExternalStore } from "react";

import { defaultUnits, saveUnitsChoice, units, type DistanceUnits } from "@wadzzo/platform/units";
import { platformBranding } from "@wadzzo/platform/branding";
import { cn } from "@wadzzo/ui/lib/cn";

const OPTIONS: { value: DistanceUnits; label: string; sample: string }[] = [
  { value: "imperial", label: "Feet & miles", sample: "250 ft · 1.2 mi" },
  { value: "metric", label: "Meters & km", sample: "75 m · 1.9 km" },
];

/** The choice only changes on this page through a reload, so there is nothing to listen to. */
const noop = () => () => undefined;

/**
 * Profile → Appearance: which units distances are shown in. Shared with the brand portal (a
 * cookie, see `@wadzzo/platform/units`). The page reloads so every distance on it switches.
 */
export function UnitsChoice() {
  // The server can't see the choice, so it renders the platform default; the browser corrects it.
  const current = useSyncExternalStore(noop, units, defaultUnits);

  const choose = (value: DistanceUnits) => {
    if (value === current) return;
    saveUnitsChoice(value);
    window.location.reload();
  };

  return (
    <div className="ar-bevel rounded-ar mt-2.5 flex items-start gap-3 p-3.5">
      <span
        className={cn(
          "mt-[1px] flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border",
          "border-ar-green/50 bg-ar-green/14 text-ar-green-hot",
        )}
      >
        <Ruler size={15} strokeWidth={2.2} />
      </span>

      <div className="min-w-0 flex-1">
        <span className="font-hud text-ar-text block text-[12.5px] font-bold tracking-[0.1em] uppercase">
          Distance units
        </span>
        <span className="text-ar-faint mt-1 block text-[11.5px] leading-relaxed">
          How far pins, trails and directions read. Shared with the {platformBranding.name} brand
          portal.
        </span>

        <div
          role="radiogroup"
          aria-label="Distance units"
          className="ar-key mt-3 grid grid-cols-2 gap-1 rounded-[12px] p-1"
        >
          {OPTIONS.map(({ value, label, sample }) => {
            const active = current === value;
            return (
              <button
                key={value}
                role="radio"
                aria-checked={active}
                onClick={() => choose(value)}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center gap-1 rounded-[9px] px-1 py-2 transition-colors",
                  active ? "bg-ar-green/18 text-ar-green-hot" : "text-ar-faint",
                )}
              >
                <span className="font-hud text-[9.5px] leading-none font-bold tracking-[0.06em] uppercase">
                  {label}
                </span>
                <span className="text-[10.5px] leading-none opacity-80">{sample}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
