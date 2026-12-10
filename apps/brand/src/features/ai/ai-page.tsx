"use client";

import { BarChart3, Download, History, KeyRound, Loader2, Store } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import toast from "react-hot-toast";

import { operationLabel } from "@wadzzo/ai/catalog";
import { platformBranding } from "@wadzzo/platform/branding";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { ErrorState } from "@wadzzo/ui/poster/error-state";
import { PageBody, PageHeader } from "@wadzzo/ui/poster/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@wadzzo/ui/poster/tabs";
import { api } from "~/utils/api";

import { downloadCsv, PeriodPicker, periodRange, type Period } from "../reports/report-kit";
import { AiHistory, type HistoryFilters } from "./ai-history";
import { AiOverview } from "./ai-overview";
import { AiProvidersSection } from "./ai-providers-section";

const TABS = ["overview", "history", "keys"] as const;
type Tab = (typeof TABS)[number];
const ME = "__me";
const ALL = "all";

/**
 * AI & credits: what the AI runs on, what it cost, every request, and the keys and models.
 * "brand": the signed-in brand's own (sidebar → AI & credits). "admin": any brand on the
 * platform, or all of them (Admin → AI usage).
 */
export function AiPage({ scope }: { scope: "brand" | "admin" }) {
  const admin = scope === "admin";
  const router = useRouter();
  const pathname = usePathname() ?? "/ai";
  const search = useSearchParams();
  const param = search?.get("tab") as Tab | null;
  const tab: Tab = param && TABS.includes(param) ? param : "overview";
  const setTab = (t: string) =>
    router.replace(t === "overview" ? pathname : `${pathname}?tab=${t}`, { scroll: false });

  const [period, setPeriod] = useState<Period>(() => periodRange("30d"));
  // Admins start on every brand; "me" is what they ran themselves.
  const [who, setWho] = useState<string>(admin ? ALL : ME);
  const [whoName, setWhoName] = useState<string | undefined>();
  const [filters, setFilters] = useState<HistoryFilters>({});

  const creatorId = who === ME ? undefined : who;
  const report = api.aiSettings.report.useQuery(
    { creatorId, from: period.from, to: period.to },
    { placeholderData: (prev) => prev, retry: false },
  );
  const brands = api.aiSettings.creators.useQuery({}, { enabled: admin, staleTime: 60_000 });
  const exp = api.aiSettings.exportHistory.useMutation();

  const pickBrand = (id: string, name?: string) => {
    setWho(id);
    setWhoName(name ?? brands.data?.find((b) => b.id === id)?.name);
  };
  const viewingSelf = who === ME;
  const refetching = report.isFetching && !report.isPending;

  const exportCsv = () =>
    exp.mutate(
      { creatorId, from: period.from, to: period.to, ...filters },
      {
        onSuccess: (rows) => {
          if (!rows.length) return toast("Nothing to export for this period");
          downloadCsv(
            `${platformBranding.filePrefix}-ai-usage-${new Date().toISOString().slice(0, 10)}.csv`,
            rows.map((r) => ({
              Time: new Date(r.at).toISOString(),
              Feature: operationLabel(r.operation),
              "Asked by": r.by,
              Brand: r.brand,
              Provider: r.provider,
              Model: r.model,
              Key: r.keySource === "brand" ? "own" : "platform",
              "Input tokens": r.inputTokens,
              "Cached input tokens": r.cachedInputTokens,
              "Output tokens": r.outputTokens,
              "Reasoning tokens": r.reasoningTokens,
              Images: r.images,
              Credits: r.credits,
              "Cost (USD)": r.usd,
              "Took (ms)": r.durationMs,
              Status: r.status,
              Error: r.error,
            })),
          );
          toast.success(`Exported ${rows.length.toLocaleString()} requests`);
        },
        onError: (e) => toast.error(e.message),
      },
    );

  const whoLabel = who === ALL ? "All brands" : who === ME ? "My own usage" : (whoName ?? "Brand");

  return (
    <PageBody wide>
      <PageHeader
        eyebrow={admin ? "Admin" : "Insights"}
        title={admin ? "AI usage" : "AI & credits"}
        description={
          admin
            ? "What every brand's AI costs: by feature, model and brand, with each request."
            : "What your AI runs on, what it costs, and every request. 1 credit = $0.001 of provider cost."
        }
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={exp.isPending}>
            {exp.isPending ? <Loader2 className="animate-spin" /> : <Download />} Export CSV
          </Button>
        }
      />

      {/* Whose usage (admins) and which period. Keys are always the viewer's own. */}
      {tab !== "keys" && (
        <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
          <PeriodPicker value={period} onChange={setPeriod} />
          {admin && (
            <Select value={who} onValueChange={(v) => pickBrand(v)}>
              <SelectTrigger className="w-full lg:ml-auto lg:w-72" aria-label="Whose usage">
                <SelectValue>
                  <span className="flex items-center gap-2">
                    <Store className="size-4" /> {whoLabel}
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="max-h-80">
                <SelectItem value={ALL}>All brands</SelectItem>
                <SelectItem value={ME}>My own usage</SelectItem>
                <SelectSeparator />
                {brands.data?.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                    {b.calls30d ? ` · ${b.calls30d}× in 30 days` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {refetching && (
            <Loader2 className="text-muted-foreground size-4 animate-spin" aria-label="Updating" />
          )}
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <TabsList variant="line" className="h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="overview">
            <BarChart3 /> Overview
          </TabsTrigger>
          <TabsTrigger value="history">
            <History /> Usage history
          </TabsTrigger>
          <TabsTrigger value="keys">
            <KeyRound /> {admin ? "Models" : "Keys & models"}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-5">
          {report.isError ? (
            <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />
          ) : (
            <div className={cn("transition-opacity", refetching && "opacity-60")}>
              <AiOverview
                report={report.data}
                loading={report.isPending}
                period={period}
                viewingSelf={viewingSelf}
                onOpenKeys={() => setTab("keys")}
                onPickBrand={pickBrand}
              />
            </div>
          )}
        </TabsContent>

        <TabsContent value="history" className="mt-5">
          <AiHistory
            scope={{ creatorId, from: period.from, to: period.to, allBrands: who === ALL }}
            filters={filters}
            onFiltersChange={setFilters}
          />
        </TabsContent>

        <TabsContent value="keys" className="mt-5">
          <div className="bg-card border-foreground/10 rounded-[1.4rem] border-2 p-4 sm:p-5">
            <AiProvidersSection />
          </div>
        </TabsContent>
      </Tabs>
    </PageBody>
  );
}
