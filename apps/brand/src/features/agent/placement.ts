import { isFullScreenRoute } from "~/features/maps/feature-flag";

/**
 * Where the brand assistant sits on a page (docs/assistant): "page" floats over any portal
 * page; null means none here, either because the map mounts its own ("map" placement, so
 * results show on the map) or because it doesn't belong (onboarding, admin, the map editor).
 */
export function chatPlacement(pathname: string): "page" | null {
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (pathname === "/pins" || under("/admin") || under("/onboarding")) return null;
  if (isFullScreenRoute(pathname)) return null;
  return "page";
}
