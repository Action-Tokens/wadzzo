import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { api } from "~/lib/api/client";
import { useUid } from "~/lib/api/queries";
import { useSession } from "~/lib/auth/session";
import { persistStorage } from "~/lib/storage";

import type { FanHunt } from "./types";

type Point = { lat: number; lng: number };

/**
 * ── Treasure hunts (docs/hunts) ─────────────────────────────────────────────
 *
 * `/api/mobile/v1/hunts…` (docs/02-api.md, Hunts). Every key starts "hunts" or "hunt", so a
 * collect (`invalidateAfterClaim`) refreshes the progress everywhere.
 */
const key = {
  around: (uid: string | null, lat: number, lng: number) => ["hunts", "around", uid, lat, lng] as const,
  all: (uid: string | null, lat: number | null, lng: number | null) => ["hunts", "all", uid, lat, lng] as const,
  mine: (uid: string | null) => ["hunts", "mine", uid] as const,
  one: (id: string, uid: string | null) => ["hunt", id, uid] as const,
};

/**
 * Live hunts around the fan, with their progress: for the map and the camera. Asked for by the
 * rounded place (about 1 km), so walking doesn't ask again at every step.
 */
export function useHuntsAround(at: Point | null) {
  const uid = useUid();
  const lat = at ? Number(at.lat.toFixed(2)) : 0;
  const lng = at ? Number(at.lng.toFixed(2)) : 0;
  return useQuery({
    queryKey: key.around(uid, lat, lng),
    queryFn: ({ signal }) => api<FanHunt[]>("/hunts", { signal, query: { lat, lng, radiusKm: 25 } }),
    enabled: Boolean(at),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Every hunt, nearest first (the Hunts list): the server's widest radius, half the world round. */
export function useAllHunts(at: Point | null, enabled: boolean) {
  const uid = useUid();
  const lat = at ? Number(at.lat.toFixed(2)) : null;
  const lng = at ? Number(at.lng.toFixed(2)) : null;
  return useQuery({
    queryKey: key.all(uid, lat, lng),
    queryFn: ({ signal }) => api<FanHunt[]>("/hunts", { signal, query: { lat, lng, radiusKm: 20_000 } }),
    enabled,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Hunts I started, ended ones too, most recent first. */
export function useMyHunts(enabled: boolean) {
  const uid = useUid();
  return useQuery({
    queryKey: key.mine(uid),
    queryFn: ({ signal }) => api<FanHunt[]>("/hunts/mine", { signal }),
    enabled: enabled && Boolean(uid),
  });
}

export function useHunt(id: string) {
  const uid = useUid();
  return useQuery({
    queryKey: key.one(id, uid),
    queryFn: ({ signal }) => api<FanHunt>(`/hunts/${encodeURIComponent(id)}`, { signal }),
    enabled: Boolean(id),
    retry: false,
  });
}

const refreshHunts = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all(["hunts", "hunt"].map((k) => qc.invalidateQueries({ queryKey: [k] })));

/** Join a hunt (idempotent): its spots' order starts counting for me. */
export function useStartHunt(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<FanHunt>(`/hunts/${encodeURIComponent(id)}/start`, { method: "POST" }),
    onSuccess: (hunt) => {
      qc.setQueryData(key.one(id, useSession.getState().user?.id ?? null), hunt);
      void refreshHunts(qc);
    },
  });
}

/** The finishing reward, once every spot is found: it goes into my collection. */
export function useClaimHuntReward(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ pinId: string; redeemCode: string | null }>(`/hunts/${encodeURIComponent(id)}/claim-reward`, { method: "POST" }),
    onSuccess: () =>
      Promise.all([
        refreshHunts(qc),
        ...["collection", "pins", "pin", "profile"].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      ]),
  });
}

/**
 * The hunt opened last (docs/hunts): the camera view shows this one when the fan is standing in
 * more than one. Kept between visits, so a walk can pause and resume.
 */
export const useFollowHunt = create<{
  huntId: string | null;
  /** Hunts whose "Hunt complete!" screen was shown, so it shows once each. */
  celebrated: string[];
  follow: (id: string) => void;
  markCelebrated: (id: string) => void;
}>()(
  persist(
    (set) => ({
      huntId: null,
      celebrated: [],
      follow: (huntId) => set({ huntId }),
      markCelebrated: (id) =>
        set((s) => ({ celebrated: [...s.celebrated.filter((x) => x !== id), id].slice(-50) })),
    }),
    { name: "wadzzo-follow-hunt", storage: persistStorage },
  ),
);
