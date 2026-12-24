"use client";

import { Pencil } from "lucide-react";

import type { CardField } from "@wadzzo/agent-contract";

import { answerText, questionText } from "./guided";
import type { GuidedState } from "./guided-store";

/**
 * The questions the chat asked about a change and the brand's answers, as chat bubbles
 * (docs/assistant, "Guided questions"). The question asked now is in the dock below.
 */
export function GuidedTranscript({
  fields,
  state,
  values,
}: {
  fields: CardField[];
  state: GuidedState;
  values: Record<string, unknown>;
}) {
  const asked = state.done ? state.keys : state.keys.slice(0, state.at);
  const rows = asked.flatMap((k) => {
    const f = fields.find((x) => x.key === k);
    return f ? [f] : [];
  });
  if (rows.length === 0) return null;
  return (
    <ol className="space-y-1.5">
      {rows.map((f) => {
        const skipped = state.skipped.includes(f.key);
        return (
          <li key={f.key} className="space-y-1">
            <p className="bg-muted/60 w-fit max-w-[85%] rounded-2xl rounded-bl-sm px-3 py-1.5 text-xs">
              {questionText(f)}
            </p>
            <p
              className={
                skipped
                  ? "text-muted-foreground ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm border border-dashed px-3 py-1.5 text-xs"
                  : "bg-primary text-primary-foreground ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-3 py-1.5 text-xs break-words"
              }
            >
              {skipped ? "Skipped" : answerText(f, values[f.key])}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

/** What the change will do, box by box; "Change" asks that one again. */
export function GuidedSummary({
  fields,
  values,
  onEdit,
}: {
  fields: CardField[];
  values: Record<string, unknown>;
  onEdit?: (key: string) => void;
}) {
  const rows = fields.filter((f) => f.kind !== "summary");
  return (
    <dl className="divide-y px-3 py-1.5 text-xs">
      {rows.map((f) => (
        <div key={f.key} className="flex items-center gap-2 py-1.5">
          <dt className="text-muted-foreground w-28 shrink-0">{f.label}</dt>
          <dd className="min-w-0 flex-1 truncate font-medium">{answerText(f, values[f.key])}</dd>
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(f.key)}
              aria-label={`Change the ${f.label.toLowerCase()}`}
              className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <Pencil className="size-3" /> Change
            </button>
          )}
        </div>
      ))}
    </dl>
  );
}
