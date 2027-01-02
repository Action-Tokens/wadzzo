import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { api } from "~/utils/api";

/** A brand an admin may work on. */
export type PickableBrand = { id: string; name: string; profileUrl: string | null };

/** "all" stays every brand, new ones included; an empty list is "not chosen yet". */
export type BrandPick = "all" | string[];

/** How many brands a pin, hotspot or chat change can be made for at once (the server's limit). */
export const MAX_COPIES = 50;

/** The brands the admin chose at the bottom of the Admin menu; kept in this browser. */
export const useAdminBrandPick = create<{
  pick: BrandPick;
  setPick: (pick: BrandPick) => void;
  /** With several picked: whose page is open, on pages about one brand at a time. */
  focus: string | null;
  setFocus: (id: string) => void;
}>()(
  persist(
    (set) => ({
      pick: [],
      setPick: (pick) => set({ pick }),
      focus: null,
      setFocus: (focus) => set({ focus }),
    }),
    {
      name: "wadzzo.admin.brands",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ pick: s.pick, focus: s.focus }),
    },
  ),
);

/** The picked brands that still exist, in the list's order; the first brand when none do. */
export function pickedBrands<T extends { id: string }>(all: T[], pick: BrandPick): T[] {
  if (pick === "all") return all;
  const ids = new Set(pick);
  const picked = all.filter((b) => ids.has(b.id));
  return picked.length ? picked : all.slice(0, 1);
}

/** What to keep for a set of ticked brands: every one of them is "all". */
export function pickOf(all: { id: string }[], ticked: Set<string>): BrandPick {
  const ids = all.filter((b) => ticked.has(b.id)).map((b) => b.id);
  return all.length > 1 && ids.length === all.length ? "all" : ids;
}

/** "Wadzzo" · "Wadzzo, Clinton" · "3 brands" · "All 12 brands". */
export function pickLabel(names: string[], total: number): string {
  if (names.length <= 2) return names.join(", ");
  return names.length === total ? `All ${total} brands` : `${names.length} brands`;
}

/** The brands this admin is working on (`picked`, never empty once loaded) and every one they may. */
export function useAdminBrands(enabled = true) {
  const query = api.fan.creator.getCreators.useQuery(undefined, {
    refetchOnWindowFocus: false,
    enabled,
  });
  const { pick, setPick } = useAdminBrandPick();
  const all = query.data;
  const picked = useMemo<PickableBrand[]>(
    () =>
      pickedBrands(all ?? [], pick).map((b) => ({
        id: b.id,
        name: b.name,
        profileUrl: b.profileUrl ?? null,
      })),
    [all, pick],
  );
  return { all, picked, pick, setPick, loading: query.isPending };
}
