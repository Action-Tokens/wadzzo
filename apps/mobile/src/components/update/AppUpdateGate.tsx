import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { useAppUpdate } from "~/lib/appUpdate";

import { ForceUpdate, UpdateBanner, type UpdateInfo } from "./ForceUpdate";

/** Where to send people when a 426 came before the version answer did. */
const FALLBACK: UpdateInfo = {
  latest: "",
  notes: [],
  storeUrl:
    Platform.OS === "android"
      ? "https://play.google.com/store/apps/details?id=com.thebillboardapp.wadzzo"
      : "https://apps.apple.com/us/app/wadzzo/id1639649037",
};

/**
 * Checks for a newer build on launch and whenever the app comes back to the
 * front, then shows the full-screen update (A/B behind) or the toast (C).
 */
export function AppUpdateGate() {
  const kind = useAppUpdate((s) => s.kind);
  const info = useAppUpdate((s) => s.info);
  const dismissed = useAppUpdate((s) => s.dismissed);
  const check = useAppUpdate((s) => s.check);
  const dismiss = useAppUpdate((s) => s.dismiss);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => sub.remove();
  }, [check]);

  if (kind === "force") return <ForceUpdate info={info ?? FALLBACK} />;
  if (kind === "suggest" && info && !dismissed.includes(info.latest)) {
    return <UpdateBanner info={info} onDismiss={dismiss} />;
  }
  return null;
}
