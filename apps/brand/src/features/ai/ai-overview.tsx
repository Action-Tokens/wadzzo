"use client";

import { formatDistanceToNow } from "date-fns";
import {
  Activity,
  Boxes,
  CheckCircle2,
  Coins,
  Cpu,
  KeyRound,
  Layers,
  Sparkles,
  Store,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";

import {
  operationLabel,
  PROVIDER_INFO,
  SLOT_INFO,
  SLOTS,
  type Provider,
  type Slot,
} from "@wadzzo/ai/catalog";
import { cn } from "@wadzzo/ui/lib/cn";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { Button } from "@wadzzo/ui/poster/button";
import { StatCard } from "@wadzzo/ui/poster/stat-card";
import { type RouterOutputs } from "~/utils/api";

import { CollectionsChart, Delta, periodLabel, type Period } from "../reports/report-kit";
import { fmtCredits, fmtTokens, fmtUsd, untilUtcMidnight } from "./format";

type Report = RouterOutputs["aiSettings"]["report"];
type Status = NonNullable<Report["status"]>;

/** The overview tab: what the AI runs on, free uses left, totals, credits per day, where they went. */
export function AiOverview({
  report,
  loading,
  period,
  viewingSelf,
  onOpenKeys,
  onPickBrand,
}: {
  report: Report | undefined;
  loading: boolean;
  period: Period;
  /** The viewer's own usage (keys can be fixed from here). */
  viewingSelf: boolean;
  onOpenKeys: () => void;
  onPickBrand: (id: string, name: string) => void;
}) {
  const r = report;
  const failedCard = r?.scope === "all" || r?.status?.unlimited === true;
  return (
    <div className="space-y-3">
      {r?.status && (
        <PlanCard status={r.status} viewingSelf={viewingSelf} onOpenKeys={onOpenKeys} />
      )}

      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {loading || !r ? (
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[98px] rounded-xl" />
          ))
        ) : (
          <>
            {/* Admins have no keys of their own: show failures instead of the own-key share. */}
            <StatCard
              label="Credits used"
              icon={Coins}
              value={fmtCredits(r.totals.credits)}
              hint={
                r.previous ? (
                  <Delta now={r.totals.credits} before={r.previous.credits} />
                ) : (
                  `≈ ${fmtUsd(r.totals.credits)} of provider cost`
                )
              }
            />
            <StatCard
              label="AI requests"
              icon={Activity}
              value={r.totals.calls.toLocaleString()}
              hint={
                r.previous ? (
                  <Delta now={r.totals.calls} before={r.previous.calls} />
                ) : (
                  periodLabel(period)
                )
              }
            />
            <StatCard
              label="Tokens"
              icon={Cpu}
              value={fmtTokens(r.totals.inputTokens + r.totals.outputTokens)}
              hint={`${fmtTokens(r.totals.inputTokens)} in · ${fmtTokens(r.totals.outputTokens)} out${
                r.totals.images ? ` · ${r.totals.images} images` : ""
              }`}
            />
            <StatCard
              label={failedCard ? "Failed requests" : "On your own key"}
              icon={failedCard ? TriangleAlert : KeyRound}
              value={
                failedCard
                  ? r.totals.failed.toLocaleString()
                  : r.totals.calls
                    ? `${Math.round((r.totals.ownKeyCalls / r.totals.calls) * 100)}%`
                    : "—"
              }
              hint={
                failedCard
                  ? r.totals.calls
                    ? `${Math.round((r.totals.failed / r.totals.calls) * 100)}% of requests`
                    : "none"
                  : `${r.totals.failed} failed request${r.totals.failed === 1 ? "" : "s"}`
              }
            />
          </>
        )}
      </dl>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {loading || !r ? (
          <Skeleton className="h-[236px] rounded-xl" />
        ) : (
          <CollectionsChart
            daily={r.daily.map((d) => ({ day: d.day, n: d.credits }))}
            from={period.from}
            to={period.to}
            title="Credits"
            format={fmtCredits}
            emptyText="No AI use in this period"
          />
        )}
        <Panel
          title="By feature"
          icon={Sparkles}
          loading={loading}
          empty="No AI use yet."
          count={r?.byOperation.length ?? 0}
        >
          {r && (
            <Bars
              rows={r.byOperation.slice(0, 8).map((o) => ({
                key: o.operation,
                label: operationLabel(o.operation),
                value: o.credits,
                detail: `${o.calls}× · ${fmtTokens(o.tokens)} tokens`,
              }))}
            />
          )}
        </Panel>
      </div>

      <div className={cn("grid gap-3", r?.scope === "all" && "lg:grid-cols-2")}>
        <Panel
          title="By model"
          icon={Layers}
          loading={loading}
          empty="No AI use yet."
          count={r?.byModel.length ?? 0}
        >
          {r && (
            <Bars
              rows={r.byModel.map((m) => ({
                key: `${m.provider}/${m.model}`,
                label: (
                  <>
                    {m.model}{" "}
                    <span className="text-muted-foreground font-normal">
                      · {PROVIDER_INFO[m.provider as Provider]?.label ?? m.provider}
                    </span>
                  </>
                ),
                value: m.credits,
                detail: `${m.calls}× · ${
                  m.images ? `${m.images} images` : `${fmtTokens(m.tokens)} tokens`
                }`,
              }))}
            />
          )}
        </Panel>
        {r?.scope === "all" && (
          <Panel
            title="Top brands"
            icon={Store}
            loading={loading}
            empty="No brand used AI in this period."
            count={r.byBrand.length}
          >
            {r.byBrand.map((b, i) => (
              <li key={b.creatorId}>
                <button
                  type="button"
                  onClick={() => onPickBrand(b.creatorId, b.name)}
                  className="hover:bg-muted -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left"
                >
                  <span className="text-muted-foreground w-4 text-xs tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{b.name}</span>
                    <span className="text-muted-foreground block text-xs">
                      {b.calls}× ·{" "}
                      {b.lastUsedAt
                        ? `last ${formatDistanceToNow(new Date(b.lastUsedAt), { addSuffix: true })}`
                        : ""}
                    </span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums">
                    {fmtCredits(b.credits)}
                  </span>
                </button>
              </li>
            ))}
          </Panel>
        )}
      </div>
    </div>
  );
}

/** What each kind of AI work runs on now, the free uses left, and what to do about it. */
function PlanCard({
  status,
  viewingSelf,
  onOpenKeys,
}: {
  status: Status;
  viewingSelf: boolean;
  onOpenKeys: () => void;
}) {
  const hasKey = SLOTS.some((s) => status.ownKey[s]);
  const failing = status.failingKeys;
  return (
    <section className="bg-card border-foreground/10 grid gap-4 rounded-[1.4rem] border-2 p-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div>
        <h2 className="label-caps flex items-center gap-1.5">
          <Boxes className="size-3.5" /> Running on
        </h2>
        <ul className="mt-3 space-y-2">
          {SLOTS.map((slot) => (
            <SlotRow key={slot} slot={slot} status={status} />
          ))}
        </ul>
        {failing.map((k) => (
          <p
            key={k.provider}
            className="mt-3 flex items-start gap-2 rounded-lg bg-amber-500/10 p-2.5 text-sm text-amber-800 dark:text-amber-200"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              The {PROVIDER_INFO[k.provider].label} key{" "}
              {k.status === "no_credits" ? "is out of credits" : "isn't working"}, so the free daily
              uses are used instead.
            </span>
          </p>
        ))}
      </div>

      <div className="bg-muted/40 rounded-xl p-3.5">
        {status.unlimited ? (
          <div className="flex h-full flex-col justify-center gap-1">
            <p className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="size-4 text-emerald-600" /> No daily limit
            </p>
            <p className="text-muted-foreground text-sm">
              Admins use the platform&apos;s keys. Every request is still logged below.
            </p>
          </div>
        ) : (
          <>
            <h2 className="label-caps">Free uses today</h2>
            <div className="mt-3 space-y-3">
              <Meter label="AI requests" left={status.text} limit={status.limit.text} />
              <Meter label="Images" left={status.image} limit={status.limit.image} />
            </div>
            <p className="text-muted-foreground mt-2 text-xs">
              They come back in {untilUtcMidnight()} (midnight UTC).
              {hasKey && " Work that runs on your own key doesn't use them."}
            </p>
            {viewingSelf && (!hasKey || failing.length > 0) && (
              <Button size="sm" className="mt-3" onClick={onOpenKeys}>
                <KeyRound /> {failing.length ? "Fix your API key" : "Connect your own key"}
              </Button>
            )}
            {viewingSelf && !hasKey && (
              <p className="text-muted-foreground mt-1.5 text-xs">
                With your own OpenAI or Gemini key there&apos;s no daily limit, and you choose the
                models.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function SlotRow({ slot, status }: { slot: Slot; status: Status }) {
  const own = status.ownKey[slot];
  const failing = !own && status.failingKeys.length > 0;
  return (
    <li className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{SLOT_INFO[slot].label}</p>
        <p className="text-muted-foreground truncate text-xs">{SLOT_INFO[slot].hint}</p>
      </div>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
          own
            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : status.unlimited
              ? "bg-sky-500/10 text-sky-700 dark:text-sky-300"
              : failing
                ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "bg-muted text-muted-foreground",
        )}
      >
        {own ? <KeyRound className="size-3" /> : <Coins className="size-3" />}
        {own
          ? `Your ${PROVIDER_INFO[own].label} key`
          : status.unlimited
            ? "Platform keys"
            : "Free daily uses"}
      </span>
    </li>
  );
}

function Meter({ label, left, limit }: { label: string; left: number; limit: number }) {
  const used = Math.max(0, limit - left);
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const out = left <= 0;
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className={cn("tabular-nums", out ? "text-red-600" : "text-muted-foreground")}>
          {out ? "All used" : `${left} of ${limit} left`}
        </span>
      </div>
      <div className="bg-foreground/10 mt-1 h-2 overflow-hidden rounded-full">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            out ? "bg-red-500" : pct > 80 ? "bg-amber-500" : "bg-primary",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function Panel({
  title,
  icon: Icon,
  loading,
  empty,
  count,
  children,
}: {
  title: string;
  icon: typeof Sparkles;
  loading: boolean;
  empty: string;
  /** How many rows there are (0 shows `empty`). */
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="bg-card border-foreground/10 rounded-[1.4rem] border-2 p-4">
      <h2 className="label-caps flex items-center gap-1.5">
        <Icon className="size-3.5" /> {title}
      </h2>
      {loading ? (
        <div className="mt-3 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-6" />
          ))}
        </div>
      ) : count === 0 ? (
        <p className="text-muted-foreground mt-3 text-sm">{empty}</p>
      ) : (
        <ul className="mt-2">{children}</ul>
      )}
    </section>
  );
}

type BarRow = { key: string; label: ReactNode; value: number; detail: string };

/** A ranked list with a bar for each row's share of the top value. */
function Bars({ rows }: { rows: BarRow[] }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <>
      {rows.map((r) => (
        <li key={r.key} className="py-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">{r.label}</span>
            <span className="shrink-0 font-semibold tabular-nums">
              {fmtCredits(r.value)}{" "}
              <span className="text-muted-foreground text-xs font-normal">credits</span>
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="bg-foreground/10 h-1.5 flex-1 overflow-hidden rounded-full">
              <div
                className="bg-primary/70 h-full rounded-full"
                style={{ width: `${max ? Math.max(2, (r.value / max) * 100) : 0}%` }}
              />
            </div>
            <span className="text-muted-foreground w-36 shrink-0 text-right text-xs tabular-nums">
              {r.detail}
            </span>
          </div>
        </li>
      ))}
    </>
  );
}
