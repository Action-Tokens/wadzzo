"use client";

import { ArrowRight, ChevronDown, Coins, KeyRound, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { PROVIDER_INFO, type Slot } from "@wadzzo/ai/catalog";
import { cn } from "@wadzzo/ui/lib/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/poster/popover";
import {
  ADMIN_AI_PAGE,
  AI_KEYS_HREF,
  AI_PAGE,
  fmtCredits,
  untilUtcMidnight,
} from "~/features/ai/format";
import { api } from "~/utils/api";

/**
 * What this kind of AI work runs on and what it cost today: "Your OpenAI key · 12 credits" or
 * "8 free uses left · 3 credits". Opens a short summary, with the way to the AI & credits page.
 */
export function AiUsagePill({
  slot = "text",
  className,
  align = "end",
}: {
  slot?: Slot;
  className?: string;
  align?: "start" | "center" | "end";
}) {
  const usage = api.ai.usage.useQuery(undefined, { staleTime: 30_000, retry: false });
  const totals = api.aiSettings.usage.useQuery({ days: 30 }, { staleTime: 30_000, retry: false });
  const s = usage.data;
  if (!s) return null;

  const own = s.ownKey[slot];
  const kind = slot === "image" ? "image" : "text";
  const left = s.unlimited ? null : s[kind];
  const out = !own && left === 0;
  const failing = s.failingKeys;
  const hasKey = Object.values(s.ownKey).some(Boolean);
  const label = own
    ? `Your ${PROVIDER_INFO[own].label} key`
    : s.unlimited
      ? "Platform keys"
      : `${left} free ${left === 1 ? "use" : "uses"} left`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors",
            out
              ? "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
              : "border-foreground/15 text-muted-foreground hover:text-foreground hover:border-foreground/40",
            className,
          )}
          title="AI usage"
        >
          {own ? <KeyRound className="size-3 shrink-0" /> : <Coins className="size-3 shrink-0" />}
          <span className="min-w-0 truncate">{label}</span>
          {totals.data && (
            <span className="shrink-0 whitespace-nowrap opacity-70">
              · {fmtCredits(totals.data.today.credits)} credits today
            </span>
          )}
          <ChevronDown className="size-3 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-[min(20rem,calc(100vw-1.5rem))] space-y-3 p-3">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <Total
            title="Today"
            credits={totals.data?.today.credits ?? 0}
            calls={totals.data?.today.calls ?? 0}
          />
          <Total
            title="Last 30 days"
            credits={totals.data?.range.credits ?? 0}
            calls={totals.data?.range.calls ?? 0}
          />
        </div>

        {s.unlimited ? (
          <p className="text-muted-foreground text-xs">
            Admins use the platform&apos;s keys, with no daily limit.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            <Meter label="Free AI uses" left={s.text} limit={s.limit.text} />
            <Meter label="Free images" left={s.image} limit={s.limit.image} />
            <p className="text-muted-foreground">Back in {untilUtcMidnight()} (midnight UTC).</p>
          </div>
        )}

        {failing.map((k) => (
          <p
            key={k.provider}
            className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300"
          >
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            The {PROVIDER_INFO[k.provider].label} key{" "}
            {k.status === "no_credits" ? "is out of credits" : "isn't working"}; free uses are used
            instead.
          </p>
        ))}

        <div className="flex flex-wrap gap-2">
          {!s.unlimited && (!hasKey || failing.length > 0) && (
            <Link
              href={AI_KEYS_HREF}
              className="bg-foreground text-background inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold"
            >
              <KeyRound className="size-3.5" /> {failing.length ? "Fix API key" : "Add API key"}
            </Link>
          )}
          <Link
            href={s.unlimited ? ADMIN_AI_PAGE : AI_PAGE}
            className="border-foreground/15 hover:border-foreground/40 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold"
          >
            See all usage <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Total({ title, credits, calls }: { title: string; credits: number; calls: number }) {
  return (
    <div className="bg-muted/60 rounded-lg p-2">
      <p className="text-muted-foreground">{title}</p>
      <p className="text-base font-semibold tabular-nums">{fmtCredits(credits)}</p>
      <p className="text-muted-foreground">
        credits · {calls} request{calls === 1 ? "" : "s"}
      </p>
    </div>
  );
}

function Meter({ label, left, limit }: { label: string; left: number; limit: number }) {
  const pct = limit ? Math.min(100, ((limit - left) / limit) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between">
        <span>{label}</span>
        <span className={cn("tabular-nums", left <= 0 ? "text-red-600" : "text-muted-foreground")}>
          {left} of {limit} left
        </span>
      </div>
      <div className="bg-foreground/10 mt-1 h-1.5 overflow-hidden rounded-full">
        <div
          className={cn("h-full rounded-full", left <= 0 ? "bg-red-500" : "bg-primary")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
