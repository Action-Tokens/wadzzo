"use client";

import { AlertTriangle, Check, Eye, Loader2, ShieldCheck } from "lucide-react";

import type { MapStyleLook } from "@wadzzo/agent-contract";
import type { QualityIssue } from "@wadzzo/map-style";

/**
 * Ask AI's quality checks under the proposed changes (step 7): what they did to the labels'
 * contrast and to the parts of the map standing apart (checked in the browser, free, with a
 * one-click fix), and an optional look by the AI at a picture of the preview (one generation).
 */
export function QualityCard({
  checkable,
  issues,
  onFix,
  look,
  looking,
  onLook,
  onFollow,
}: {
  /** False when the map has no land layer of its own to check against (a Standard basemap). */
  checkable: boolean;
  issues: QualityIssue[];
  onFix: (issue: QualityIssue) => void;
  look: MapStyleLook | undefined;
  looking: boolean;
  onLook: () => void;
  /** Apply the changes, then ask for this. */
  onFollow: (ask: string) => void;
}) {
  return (
    <section aria-label="Checks" className="space-y-2 rounded-lg border p-2.5">
      <p className="flex items-center gap-1.5 text-xs font-semibold">
        <ShieldCheck className="text-primary size-3.5" />
        Checks
      </p>

      {!checkable ? (
        <p className="text-muted-foreground text-[11px] leading-snug">
          This basemap&apos;s own labels can&apos;t be checked here. Have the AI look at it instead.
        </p>
      ) : issues.length === 0 ? (
        <p className="text-muted-foreground flex items-start gap-1.5 text-[11px] leading-snug">
          <Check className="mt-0.5 size-3 shrink-0 text-emerald-600" />
          No new problems: labels are no harder to read, and water, land and roads still stand
          apart.
        </p>
      ) : (
        <ul className="space-y-2">
          {issues.map((issue) => (
            <li key={issue.id} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-semibold">{issue.title}</p>
                <p className="text-muted-foreground text-[11px] leading-snug break-words">
                  {issue.detail}
                </p>
              </div>
              {issue.fix.length > 0 && (
                <button
                  type="button"
                  onClick={() => onFix(issue)}
                  title="Adds changes that fix it to the list"
                  className="text-primary shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold hover:underline"
                >
                  Fix
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="border-t pt-2">
        {look ? (
          look.good ? (
            <p className="text-muted-foreground flex items-start gap-1.5 text-[11px] leading-snug">
              <Eye className="mt-0.5 size-3 shrink-0" />
              The AI looked at the preview: it looks right.
            </p>
          ) : (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold">
                <Eye className="size-3" />
                The AI looked at the preview
              </p>
              <ul className="space-y-1.5">
                {look.notes.map((n) => (
                  <li key={n.text} className="space-y-0.5 text-[11px] leading-snug">
                    <p>{n.text}</p>
                    <button
                      type="button"
                      onClick={() => onFollow(n.ask)}
                      className="text-primary text-left font-semibold hover:underline"
                    >
                      Apply, then: “{n.ask}”
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={looking}
              onClick={onLook}
              className="hover:bg-foreground/5 flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold disabled:opacity-60"
            >
              {looking ? <Loader2 className="size-3 animate-spin" /> : <Eye className="size-3" />}
              {looking ? "Looking at the preview…" : "Have the AI look at it"}
            </button>
            {!looking && <span className="text-muted-foreground text-[11px]">1 generation</span>}
          </div>
        )}
      </div>
    </section>
  );
}
