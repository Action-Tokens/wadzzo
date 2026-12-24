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

/** The pages whose map mounts the assistant: the brand's own, and an admin's acting for a brand. */
const CHAT_MAPS = ["/pins", "/admin/maps"];

/**
 * Where a chat card that needs the map goes (tap the map, a new hunt): nowhere when this page
 * is already a chat's map, so an admin acting for a brand stays on that brand's map; else the
 * brand's own map.
 */
export function mapPageFor(pathname: string): string | null {
  return CHAT_MAPS.includes(pathname) ? null : "/pins";
}
