"use client";

import { MAX_HUNT_PLAYERS } from "@wadzzo/schemas/hunt";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import { Input } from "@wadzzo/ui/poster/input";

import { Field } from "~/ui/form-page";

/**
 * How many fans can play (docs/hunts): no limit, or a number. Once full, new fans can't join and
 * those playing carry on. It may change while live, but not below the fans already playing.
 */
export function PlayerLimit({
  value,
  onChange,
  disabled,
  id = "hunt-players",
}: {
  value: number | null;
  onChange: (n: number | null) => void;
  disabled: boolean;
  id?: string;
}) {
  return (
    <Field
      label="How many fans can play"
      optional={false}
      hint={
        value == null
          ? "Anyone can join, as many fans as like."
          : "Once this many fans have joined, no one new can. Those playing can finish."
      }
    >
      <fieldset disabled={disabled} className="space-y-2">
        <Segmented
          label="How many fans can play"
          className="flex w-full [&>button]:flex-1"
          value={value == null ? "none" : "limit"}
          onChange={(c) => !disabled && onChange(c === "none" ? null : (value ?? 100))}
          options={[
            { id: "none", label: "No limit" },
            { id: "limit", label: "Set a limit" },
          ]}
        />
        {value != null && (
          <Input
            id={id}
            type="number"
            aria-label="Most fans who can play"
            min={1}
            max={MAX_HUNT_PLAYERS}
            value={value}
            onChange={(e) =>
              onChange(
                Math.min(MAX_HUNT_PLAYERS, Math.max(1, Math.floor(Number(e.target.value)) || 1)),
              )
            }
          />
        )}
      </fieldset>
    </Field>
  );
}
