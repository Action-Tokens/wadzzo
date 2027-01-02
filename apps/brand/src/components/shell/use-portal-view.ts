"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

import { isSharedPage, portalView, type PortalAccessState, type PortalView } from "./access-rules";

const VIEW_KEY = "wadzzo.portal.view";
const subscribeNever = () => () => undefined;

function readLast(): PortalView | null {
  try {
    const v = sessionStorage.getItem(VIEW_KEY);
    return v === "admin" || v === "creator" ? v : null;
  } catch {
    return null;
  }
}

/** The view (creator or admin) this page is in; remembered per tab for the pages both share. */
export function usePortalView({ isAdmin, isApprovedCreator }: PortalAccessState): PortalView {
  const pathname = usePathname() ?? "";
  const last = useSyncExternalStore(subscribeNever, readLast, () => null);
  const view = portalView({ pathname, isAdmin, isApprovedCreator, last });
  const shared = isSharedPage(pathname);
  useEffect(() => {
    if (shared) return;
    try {
      sessionStorage.setItem(VIEW_KEY, view);
    } catch {
      /* storage unavailable: shared pages open in the creator view */
    }
  }, [shared, view]);
  return view;
}
