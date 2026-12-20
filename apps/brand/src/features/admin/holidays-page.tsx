"use client";

import { PartyPopper, Pencil, Snowflake } from "lucide-react";
import { useState } from "react";

import { Button } from "@wadzzo/ui/poster/button";
import { PageBody, PageHeader } from "@wadzzo/ui/poster/page-header";
import { Skeleton } from "@wadzzo/ui/components/skeleton";
import { SEASONAL_THEME_LABELS, type SeasonalThemeId } from "@wadzzo/utils/seasonal-themes";
import { api, type RouterOutputs } from "~/utils/api";

import { PlatformSeasonsDialog, seasonSummary } from "./platform-seasons-dialog";

type Row = RouterOutputs["admin"]["platforms"]["seasonalThemes"][number];

const ICONS: Record<SeasonalThemeId, typeof Snowflake> = {
  christmas: Snowflake,
  newYear: PartyPopper,
};

const formatDay = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/**
 * Admin › Holidays: switch the Christmas and New Year decorations on or off and set their days.
 * Wadzzo's portal lists every platform; a partner platform's portal (Clinton County) only its own.
 */
export default function HolidaysPage() {
  const seasons = api.admin.platforms.seasonalThemes.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const [editing, setEditing] = useState<Row | null>(null);
  const several = (seasons.data?.length ?? 0) > 1;

  return (
    <PageBody>
      <PageHeader
        eyebrow="Admin"
        title="Holidays"
        description={
          several
            ? "Christmas and New Year decorations on each platform's sites, brand panel and app. Visitors can still turn them off for themselves."
            : "Christmas and New Year decorations on this platform's sites, brand panel and app. Visitors can still turn them off for themselves."
        }
      />

      <div className="mt-6 grid gap-4">
        {seasons.isPending ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : seasons.error ? (
          <p className="text-destructive text-sm">Couldn&apos;t load the holiday decorations.</p>
        ) : (
          seasons.data.map((row) => (
            <section key={row.id} className="grid gap-4 rounded-xl border p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-hud text-lg font-bold">{row.name}</h2>
                  <p className="text-muted-foreground text-sm">{seasonSummary(row.themes)}</p>
                </div>
                <Button variant="outline" onClick={() => setEditing(row)}>
                  <Pencil /> Change
                </Button>
              </header>
              <ul className="grid gap-2 sm:grid-cols-2">
                {(Object.keys(SEASONAL_THEME_LABELS) as SeasonalThemeId[]).map((id) => {
                  const Icon = ICONS[id];
                  const theme = row.themes[id];
                  return (
                    <li key={id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
                      <Icon className="text-primary size-5 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">
                          {SEASONAL_THEME_LABELS[id]}
                        </span>
                        <span className="text-muted-foreground block text-xs">
                          {theme.enabled
                            ? `${formatDay(theme.startsOn)} – ${formatDay(theme.endsOn)}`
                            : "Off"}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      {editing && (
        <PlatformSeasonsDialog
          platform={editing}
          saved={editing.themes}
          onClose={() => setEditing(null)}
        />
      )}
    </PageBody>
  );
}
