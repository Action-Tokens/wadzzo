import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { api } from "~/lib/api/client";
import { persistStorage } from "~/lib/storage";

/**
 * ── Seasonal themes ────────────────────────────────────────────────────────
 *
 * The holiday decorations a Wadzzo super admin switches on per platform (brand portal › Admin ›
 * Platforms › Holiday decorations): Christmas (snow, lights, Santa) and Happy New Year
 * (fireworks, a greeting). Served by `GET /api/mobile/v1/seasonal-themes`; which one shows is
 * decided on the phone's own calendar day. Where the two overlap, New Year shows.
 *
 * The rules are the web's (`packages/utils/src/seasonal-themes.ts` in the wadzzo repo); this app
 * is its own npm project, so the few lines are kept here too. Change both together.
 */

export type SeasonalThemeId = "christmas" | "newYear";
export type SeasonalThemeSetting = { enabled: boolean; startsOn: string; endsOn: string };
export type SeasonalThemes = Record<SeasonalThemeId, SeasonalThemeSetting>;

/** A calendar day as YYYY-MM-DD by the phone's clock. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const isLive = (setting: SeasonalThemeSetting | undefined, today: string) =>
  !!setting?.enabled && setting.startsOn <= today && today <= setting.endsOn;

/** The theme to show today, if any. The New Year theme wins where the two overlap. */
export function activeSeasonalTheme(
  themes: SeasonalThemes | null | undefined,
  now: Date = new Date(),
): SeasonalThemeId | null {
  if (!themes) return null;
  const today = localDay(now);
  if (isLive(themes.newYear, today)) return "newYear";
  if (isLive(themes.christmas, today)) return "christmas";
  return null;
}

/** The year the New Year greeting names: the year its last day falls in ("Happy New Year 2027"). */
export function newYearGreetingYear(themes: SeasonalThemes): number {
  return Number(themes.newYear.endsOn.slice(0, 4));
}

/** What the admin set for this platform. Kept for a while; a failed request shows nothing. */
export function useSeasonalThemesQuery() {
  return useQuery({
    queryKey: ["seasonal-themes"],
    queryFn: ({ signal }) => api<SeasonalThemes>("/seasonal-themes", { signal }),
    staleTime: 10 * 60_000,
    refetchInterval: 60 * 60_000,
  });
}

/** The theme showing today; checked again every ten minutes, so midnight brings New Year in. */
export function useSeasonalTheme(): SeasonalThemeId | null {
  const { data } = useSeasonalThemesQuery();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10 * 60_000);
    return () => clearInterval(timer);
  }, []);
  return activeSeasonalTheme(data, now);
}

/* ── The fan's own choice ────────────────────────────────────────────────── */

interface HolidayPreferenceState {
  /** The fan can turn the decorations off for themselves (Profile › Appearance). */
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  /** New Year greetings the fan closed, by year, so each stays away once closed. */
  closedGreetings: number[];
  closeGreeting: (year: number) => void;
}

export const useHolidayPreference = create<HolidayPreferenceState>()(
  persist(
    (set) => ({
      enabled: true,
      setEnabled: (enabled) => set({ enabled }),
      closedGreetings: [],
      closeGreeting: (year) =>
        set((state) => ({ closedGreetings: [...state.closedGreetings.filter((y) => y !== year), year] })),
    }),
    { name: "wadzzo-holiday", storage: persistStorage },
  ),
);
