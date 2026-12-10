"use client";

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
