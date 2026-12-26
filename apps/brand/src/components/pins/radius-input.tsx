"use client";

import { useState } from "react";
import { useController, type Control, type FieldValues, type Path } from "react-hook-form";

import {
  formatDistance,
  metresToShort,
  shortToMetres,
  shortUnit,
  type DistanceUnits,
} from "@wadzzo/platform/units";
import { Input } from "@wadzzo/ui/poster/input";

import { useDistanceUnits } from "~/lib/use-distance-units";

/** "ft" or "m": the unit the radius is typed in, as text for a label ("Drop radius (ft)"). */
export function RadiusUnit({ long = false }: { long?: boolean }) {
  const unit = shortUnit({ units: useDistanceUnits() });
  return <>{long ? (unit === "ft" ? "feet" : "meters") : unit}</>;
}

/** How close a fan must be to collect any pin (`AR_CAPTURE_RADIUS` in @wadzzo/ar-core). */
const COLLECT_WITHIN_M = 75;

/** Under the drop radius: where the pin lands, and how close fans collect it from. */
export function DropRadiusHint() {
  const units = useDistanceUnits();
  return (
    <>
      The pin drops at a random place within this distance. Fans collect it from within{" "}
      {formatDistance(COLLECT_WITHIN_M, { units })}.
    </>
  );
}

const toText = (m: unknown, units: DistanceUnits) =>
  typeof m === "number" && Number.isFinite(m)
    ? String(Math.round(metresToShort(m, { units }) * 100) / 100)
    : "";

/**
 * A pin radius typed in the person's units (feet or metres). The form value
 * stays metres either way, so saving, previews and templates don't change.
 */
export function RadiusInput<T extends FieldValues>({
  control,
  name = "radius" as Path<T>,
  id = "radius",
  min,
  className,
  placeholder,
}: {
  control: Control<T>;
  name?: Path<T>;
  id?: string;
  /** In metres. */
  min?: number;
  className?: string;
  placeholder?: string;
}) {
  const { field } = useController({ control, name });
  const units = useDistanceUnits();
  // What the box shows, the metres it stands for and its units. A value set from outside (a
  // template, Ask AI), or the units settling after the first render, refills the box.
  const [shown, setShown] = useState(() => ({
    metres: field.value as unknown,
    units,
    text: toText(field.value, units),
  }));
  if (!Object.is(field.value, shown.metres) || units !== shown.units)
    setShown({ metres: field.value, units, text: toText(field.value, units) });

  return (
    <Input
      id={id}
      name={field.name}
      ref={field.ref}
      type="number"
      step="any"
      min={min === undefined ? undefined : Math.ceil(metresToShort(min, { units }))}
      className={className}
      placeholder={placeholder}
      value={shown.text}
      onBlur={field.onBlur}
      onChange={(e) => {
        const n = e.target.valueAsNumber;
        const metres = Number.isFinite(n) ? shortToMetres(n, { units }) : NaN;
        setShown({ metres, units, text: e.target.value });
        field.onChange(metres);
      }}
    />
  );
}
