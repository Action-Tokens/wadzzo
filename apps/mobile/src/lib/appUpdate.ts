import { Platform } from "react-native";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { UpdateInfo } from "~/components/update/ForceUpdate";
import { api, APP_BUILD, APP_VERSION, onApiUpgradeRequired } from "~/lib/api/client";
import { persistStorage } from "~/lib/storage";

/**
 * ── App updates ────────────────────────────────────────────────────────────
 *
 * Asks the server (which reads the App Store) whether this build is behind:
 *   A or B behind → "force": the full-screen "Update ready", can't be skipped
 *   only C behind → "suggest": the dismissible toast, once per version
 * A 426 from any API call also forces it, so a build can't keep working
 * against a server that has moved on.
 */

type VersionResponse = {
  latest: string | null;
  build: number | null;
  channel: "store" | "beta";
  update: "force" | "suggest" | "none";
  notes: string[];
  storeUrl: string;
};

interface AppUpdateState {
  kind: "force" | "suggest" | "none";
  info: UpdateInfo | null;
  /** Versions whose toast was dismissed. */
  dismissed: string[];
  check: () => Promise<void>;
  dismiss: () => void;
}

export const useAppUpdate = create<AppUpdateState>()(
  persist(
    (set, get) => ({
      kind: "none",
      info: null,
      dismissed: [],

      check: async () => {
        try {
          const r = await api<VersionResponse>("/app/version", {
            query: { platform: Platform.OS, version: APP_VERSION, build: APP_BUILD },
          });
          if (!r.latest || r.update === "none") {
            // A 426 already forced it; don't undo that on a stale answer.
            if (get().kind !== "force") set({ kind: "none", info: null });
            return;
          }
          set({
            kind: r.update,
            info: {
              // Same version, newer build (TestFlight): show the build too.
              latest: r.latest === APP_VERSION && r.build ? `${r.latest} (${r.build})` : r.latest,
              notes: r.notes,
              storeUrl: r.storeUrl,
            },
          });
        } catch {
          // Offline or server down: never block on this.
        }
      },

      dismiss: () => {
        const latest = get().info?.latest;
        if (latest) set((s) => ({ dismissed: [...s.dismissed.slice(-4), latest] }));
      },
    }),
    {
      name: "wadzzo-app-update",
      storage: persistStorage,
      partialize: (s) => ({ dismissed: s.dismissed }),
    },
  ),
);

onApiUpgradeRequired(() => {
  const { kind, check } = useAppUpdate.getState();
  if (kind === "force") return;
  useAppUpdate.setState({ kind: "force" });
  // Fetch the version and notes to show; the screen waits for them.
  void check().then(() => useAppUpdate.setState({ kind: "force" }));
});
