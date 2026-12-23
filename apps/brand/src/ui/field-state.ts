/** How a form box is marked (docs/superpowers/specs/2026-12-23-step-panels-design.md). */
export type FieldState = {
  /** Shown after the label: "Required", "(optional)", or nothing. */
  tag: "Required" | "(optional)" | null;
  /** The box's border: strong (required), light (optional) or red (a problem). */
  tone: "required" | "optional" | "invalid";
};

/**
 * `optional` defaults to "not required"; pass `optional: false` for a control that always has a
 * value (a switch, a choice of cards) so it gets no tag.
 */
export function fieldState({
  required,
  optional = !required,
  error,
}: {
  required?: boolean;
  optional?: boolean;
  error?: string;
}): FieldState {
  return {
    tag: required ? "Required" : optional ? "(optional)" : null,
    tone: error ? "invalid" : required ? "required" : "optional",
  };
}
