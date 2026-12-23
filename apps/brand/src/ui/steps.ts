/** One step of a step-by-step panel (docs/superpowers/specs/2026-12-23-step-panels-design.md). */
export type Step = { id: string; label: string };

export type StepNav = {
  index: number;
  total: number;
  label: string;
  prev: string | null;
  next: string | null;
  isFirst: boolean;
  isLast: boolean;
};

const indexOf = (steps: Step[], id: string) =>
  Math.max(
    0,
    steps.findIndex((s) => s.id === id),
  );

/** Where `current` is among `steps` (an unknown id counts as the first step). */
export function stepNav(steps: Step[], current: string): StepNav {
  const index = indexOf(steps, current);
  const total = steps.length;
  return {
    index,
    total,
    label: steps[index]?.label ?? "",
    prev: steps[index - 1]?.id ?? null,
    next: steps[index + 1]?.id ?? null,
    isFirst: index === 0,
    isLast: index >= total - 1,
  };
}

/** "Step 2 of 4 · Look". */
export function progressText(steps: Step[], current: string): string {
  const n = stepNav(steps, current);
  return `Step ${n.index + 1} of ${n.total} · ${n.label}`;
}

/** A step can be opened when it is at or before the furthest step reached. */
export function canOpenStep(steps: Step[], reached: string, target: string): boolean {
  return indexOf(steps, target) <= indexOf(steps, reached);
}

/** How long after a step opens a press on its main button is ignored. */
export const STEP_SETTLE_MS = 500;

/**
 * A press that lands this soon after the step opened (`openedAt`, ms) is the second click of a
 * double-click on Next, which moved under the pointer: Create must not take it.
 */
export const justOpened = (openedAt: number | null, now: number) =>
  openedAt !== null && now - openedAt < STEP_SETTLE_MS;
