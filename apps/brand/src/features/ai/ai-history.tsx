"use client";

import { format, formatDistanceToNow } from "date-fns";
import { History, Loader2 } from "lucide-react";

import { OPERATION_LABELS, PROVIDER_INFO, PROVIDERS, type Provider } from "@wadzzo/ai/catalog";
import { StatusPill } from "@wadzzo/ui/patterns/status-pill";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { DataTable, type Column } from "~/ui/data-table";
import { api, type RouterOutputs, type RouterInputs } from "~/utils/api";

import { fmtCredits, fmtTokens, fmtUsd } from "./format";

type Row = RouterOutputs["aiSettings"]["history"]["items"][number];
export type HistoryFilters = Omit<
  RouterInputs["aiSettings"]["exportHistory"],
  "creatorId" | "from" | "to"
>;

const ANY = "__any";

/** Every AI request, newest first, with filters. */
export function AiHistory({
  scope,
  filters,
  onFiltersChange,
}: {
  /** creatorId / period from the page. */
  scope: { creatorId?: string; from?: Date; to?: Date; allBrands: boolean };
  filters: HistoryFilters;
  onFiltersChange: (f: HistoryFilters) => void;
}) {
  const history = api.aiSettings.history.useInfiniteQuery(
    {
      creatorId: scope.creatorId,
      from: scope.from,
      to: scope.to,
      ...filters,
      limit: 50,
    },
    { getNextPageParam: (p) => p.nextCursor, placeholderData: (prev) => prev },
  );
  const rows = history.data?.pages.flatMap((p) => p.items);
  const set = (patch: Partial<HistoryFilters>) => onFiltersChange({ ...filters, ...patch });
  const filtered = Object.values(filters).some(Boolean);

  const columns: Column<Row>[] = [
    {
      id: "feature",
      header: "Feature",
      skeleton: "short",
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">
            {OPERATION_LABELS[r.operation] ?? r.operation}
          </p>
          <p className="text-muted-foreground truncate text-xs">
            {r.by}
            {scope.allBrands && r.brand && r.brand !== r.by ? ` · ${r.brand}` : ""}
          </p>
          {r.error && (
            <p className="truncate text-xs text-red-600" title={r.error}>
              {r.error}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "when",
      header: "When",
      skeleton: "short",
      cell: (r) => (
        <span
          className="text-muted-foreground whitespace-nowrap"
          title={format(new Date(r.at), "PPpp")}
        >
          {formatDistanceToNow(new Date(r.at), { addSuffix: true })}
        </span>
      ),
    },
    {
      id: "model",
      header: "Model",
      skeleton: "short",
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate text-sm">{r.model}</p>
          <p className="text-muted-foreground text-xs">
            {PROVIDER_INFO[r.provider as Provider]?.label ?? r.provider}
          </p>
        </div>
      ),
    },
    {
      id: "key",
      header: "Key",
      skeleton: "pill",
      cell: (r) =>
        r.keySource === "brand" ? (
          <StatusPill tone="success">Own key</StatusPill>
        ) : (
          <StatusPill tone="neutral">Platform</StatusPill>
        ),
    },
    {
      id: "tokens",
      header: "Tokens",
      align: "right",
      skeleton: "number",
      mobileLabel: "Tokens in / out",
      cell: (r) => (
        <span
          className="text-muted-foreground whitespace-nowrap tabular-nums"
          title={`Input ${r.inputTokens.toLocaleString()} (cached ${r.cachedInputTokens.toLocaleString()}) · output ${r.outputTokens.toLocaleString()} (reasoning ${r.reasoningTokens.toLocaleString()})`}
        >
          {r.images
            ? `${r.images} image${r.images === 1 ? "" : "s"}`
            : `${fmtTokens(r.inputTokens)} / ${fmtTokens(r.outputTokens)}`}
        </span>
      ),
    },
    {
      id: "credits",
      header: "Credits",
      align: "right",
      skeleton: "number",
      cell: (r) => (
        <span className="font-semibold tabular-nums" title={fmtUsd(r.credits)}>
          {fmtCredits(r.credits)}
        </span>
      ),
    },
    {
      id: "time",
      header: "Took",
      align: "right",
      skeleton: "number",
      cell: (r) => (
        <span className="text-muted-foreground tabular-nums">
          {(r.durationMs / 1000).toFixed(1)}s
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      skeleton: "pill",
      cell: (r) =>
        r.status === "ok" ? (
          <StatusPill tone="success">Done</StatusPill>
        ) : (
          <StatusPill tone="danger">Failed</StatusPill>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Filter
          label="Feature"
          value={filters.operation}
          onChange={(v) => set({ operation: v })}
          options={Object.entries(OPERATION_LABELS).map(([value, label]) => ({ value, label }))}
          allLabel="All features"
          width="w-52"
        />
        <Filter
          label="Provider"
          value={filters.provider}
          onChange={(v) => set({ provider: v as Provider | undefined })}
          options={PROVIDERS.map((p) => ({ value: p, label: PROVIDER_INFO[p].label }))}
          allLabel="All providers"
        />
        <Filter
          label="Key"
          value={filters.keySource}
          onChange={(v) => set({ keySource: v as "brand" | "platform" | undefined })}
          options={[
            { value: "brand", label: "Own key" },
            { value: "platform", label: "Platform key" },
          ]}
          allLabel="Any key"
        />
        <Filter
          label="Status"
          value={filters.status}
          onChange={(v) => set({ status: v as "ok" | "failed" | undefined })}
          options={[
            { value: "ok", label: "Done" },
            { value: "failed", label: "Failed" },
          ]}
          allLabel="Any status"
        />
        {filtered && (
          <Button variant="ghost" size="sm" onClick={() => onFiltersChange({})}>
            Clear filters
          </Button>
        )}
        {history.isFetching && !history.isFetchingNextPage && (
          <Loader2 className="text-muted-foreground size-4 animate-spin" aria-label="Updating" />
        )}
      </div>

      <DataTable
        label="AI requests"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={history.isPending}
        error={history.isError ? history.error.message : null}
        onRetry={() => void history.refetch()}
        empty={{
          icon: History,
          title: filtered ? "Nothing matches" : "No AI requests yet",
          description: filtered
            ? "Try other filters or a longer period."
            : "Every AI request shows up here, with its tokens and credits.",
        }}
        footer={
          history.hasNextPage ? (
            <div className="flex justify-center p-3">
              <Button
                variant="outline"
                size="sm"
                disabled={history.isFetchingNextPage}
                onClick={() => void history.fetchNextPage()}
              >
                {history.isFetchingNextPage && <Loader2 className="animate-spin" />} Show more
              </Button>
            </div>
          ) : undefined
        }
      />
    </div>
  );
}

function Filter({
  label,
  value,
  onChange,
  options,
  allLabel,
  width = "w-40",
}: {
  label: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  options: { value: string; label: string }[];
  allLabel: string;
  width?: string;
}) {
  return (
    <Select value={value ?? ANY} onValueChange={(v) => onChange(v === ANY ? undefined : v)}>
      <SelectTrigger className={width} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        <SelectItem value={ANY}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
