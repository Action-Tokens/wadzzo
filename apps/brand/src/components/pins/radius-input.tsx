"use client";

import { useState } from "react";
import { useController, type Control, type FieldValues, type Path } from "react-hook-form";

import { metresToShort, shortToMetres, shortUnit } from "@wadzzo/platform/units";
import { Input } from "@wadzzo/ui/poster/input";

/** "Collection radius (ft)": the unit the radius input is typed in on this platform. */
export const radiusUnit = shortUnit;

const toText = (m: unknown) =>
  typeof m === "number" && Number.isFinite(m)
    ? String(Math.round(metresToShort(m) * 100) / 100)
    : "";

/**
 * A pin radius typed in the platform's units (metres, or feet on US platforms). The form value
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
  // What the box shows, and the metres it stands for. A value set from outside (a template,
  // Ask AI) differs from those metres, so the box is refilled from it.
  const [shown, setShown] = useState(() => ({
    metres: field.value as unknown,
    text: toText(field.value),
  }));
  if (!Object.is(field.value, shown.metres))
    setShown({ metres: field.value, text: toText(field.value) });

  return (
    <Input
      id={id}
      name={field.name}
      ref={field.ref}
      type="number"
      step="any"
      min={min === undefined ? undefined : Math.ceil(metresToShort(min))}
      className={className}
      placeholder={placeholder}
      value={shown.text}
      onBlur={field.onBlur}
      onChange={(e) => {
        const n = e.target.valueAsNumber;
        const metres = Number.isFinite(n) ? shortToMetres(n) : NaN;
        setShown({ metres, text: e.target.value });
        field.onChange(metres);
      }}
    />
  );
}
