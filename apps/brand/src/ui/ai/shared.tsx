"use client";

import { Coins } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";

import { AiCostChip, costSummary } from "@wadzzo/ui/patterns/ai-cost-chip";
import { api } from "~/utils/api";

import { AiUsagePill } from "./ai-usage-pill";

/** The brand's local wall-clock time and zone, so the AI picks sensible dates. */
export function localNow() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    now: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/** "YYYY-MM-DDTHH:mm" (local) → Date, or undefined. */
export function fromLocal(v: string | null | undefined) {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** HTML → plain text (for passing rich-text fields as AI context). */
export const htmlToText = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** What this AI work runs on (own key or free uses left) and today's credits; opens the details. */
export function AiQuota({ kind, className }: { kind: "text" | "image"; className?: string }) {
  return <AiUsagePill slot={kind} className={className} />;
}

/** Where an answer's cost is looked up: calls since a moment (by operation), or one job / run. */
export type AiCostTarget = {
  since: Date;
  operations?: string[];
  jobId?: string;
  /** Several jobs that together made one answer (the map editor's plan, edit and look). */
  jobIds?: string[];
};

/**
 * Remembers when an AI request was sent, so its cost can be shown once the answer is back.
 * Call `start()` when sending (onMutate) and `done()` when the answer arrives (onSuccess);
 * render `<AiCostNote target={cost.target} />` beside the button that asked.
 */
export function useAiCost(operations?: string[]) {
  const [state, setState] = useState<{ since: Date; ready: boolean } | null>(null);
  const key = operations?.join(",");
  return useMemo(
    () => ({
      start: () => setState({ since: new Date(), ready: false }),
      done: () =>
        setState((s) => (s ? { ...s, ready: true } : { since: new Date(0), ready: true })),
      reset: () => setState(null),
      target:
        state?.ready === true
          ? { since: state.since, operations: key ? key.split(",") : undefined }
          : null,
    }),
    [state, key],
  );
}

/** The small cost coin beside an AI button (see `AiCostChip`); hidden until the answer is back. */
export function AiCostNote({
  target,
  className,
  done,
  toastOnly,
}: {
  target: AiCostTarget | null | undefined;
  className?: string;
  /** Also show a success toast with this title and the cost, once, when the cost arrives. */
  done?: string;
  /** Only the toast: for an icon-sized button with no room beside it. */
  toastOnly?: boolean;
}) {
  const q = api.aiSettings.callCost.useQuery(
    target
      ? {
          since: target.since,
          operations: target.operations,
          jobId: target.jobId,
          jobIds: target.jobIds,
        }
      : { since: new Date(0) },
    { enabled: !!target, staleTime: Infinity, refetchOnWindowFocus: false, retry: false },
  );
  const key = target ? targetKey(target) : null;
  const data = q.data;
  useEffect(() => {
    if (!done || !key || !data || data.calls === 0 || announced.has(key)) return;
    announced.add(key);
    toast.success(
      <span className="grid gap-0.5">
        <span className="font-semibold">{done}</span>
        <span className="text-muted-foreground inline-flex items-center gap-1 text-xs whitespace-nowrap tabular-nums">
          <Coins className="size-3 text-amber-500" /> {costSummary(data)}
        </span>
      </span>,
      { id: `ai-cost:${key}`, duration: 5000 },
    );
  }, [done, key, data]);
  if (!target || toastOnly) return null;
  return <AiCostChip cost={q.data} loading={q.isLoading} className={className} />;
}

/** Answers whose cost toast was shown, so remounting doesn't show it again. */
const announced = new Set<string>();
const targetKey = (t: AiCostTarget) =>
  t.jobIds?.join(",") ?? t.jobId ?? `${t.since.getTime()}:${t.operations?.join(",") ?? ""}`;
