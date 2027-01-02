import {
  adminNavFor,
  BRAND_NAV,
  brandEntryGroup,
  type BrandEntry,
  type NavGroup,
  type NavItem,
} from "./nav";

export interface PortalAccessState {
  isAdmin: boolean;
  isApprovedCreator: boolean;
}

/** Only approved creators can access creator portal pages and actions. */
export function canAccessCreatorSide({ isApprovedCreator }: PortalAccessState): boolean {
  return isApprovedCreator;
}

/** Only admins can access admin routes. */
export function canAccessAdminSide(isAdmin: boolean): boolean {
  return isAdmin;
}

/** Where an admin without a working brand of their own lands: the admin map. */
export const ADMIN_HOME = "/admin/maps";

/** Where the map editor exits back to: the admin screen that opened it, or the brand's map. */
export function editorExitRoute({
  viaAdmin,
  creatorId,
}: {
  viaAdmin: boolean;
  creatorId: string | null;
}): string {
  if (!viaAdmin) return "/pins";
  return creatorId ? `${ADMIN_HOME}?brand=${encodeURIComponent(creatorId)}` : "/admin/platforms";
}

/**
 * Default landing route: a brand (with or without admin access) gets its map, /pins;
 * an admin without an approved brand gets the admin map.
 */
export function getPortalLandingRoute({ isAdmin, isApprovedCreator }: PortalAccessState): string {
  if (isAdmin && !isApprovedCreator) return ADMIN_HOME;
  return "/pins";
}

export type BrandRecord =
  { onThisPlatform: boolean; aprovalSend: boolean; approved: boolean | null } | null | undefined;

/** Which way into a brand an admin without a working one should be offered. */
export function brandEntryFor(applies: boolean, c: BrandRecord): BrandEntry | null {
  if (!applies) return null;
  if (c == null) return "join";
  if (!c.onThisPlatform || c.approved === false) return null; // another platform's brand, or refused
  return c.aprovalSend ? "pending" : "finish";
}

/** The portal's two sides. Each has its own menu; neither shows the other's buttons. */
export type PortalView = "creator" | "admin";

/** Pages both views share: they stay in the view you came from. */
const SHARED_PAGES = ["/settings"];

const under = (pathname: string, p: string) => pathname === p || pathname.startsWith(`${p}/`);

export const isSharedPage = (pathname: string) => SHARED_PAGES.some((p) => under(pathname, p));

/**
 * Which view a page is shown in. It follows the page, so links, reloads and Back agree with the
 * menu; `last` (the view before this page) decides on shared pages. Only an admin with an
 * approved brand has both views.
 */
export function portalView({
  pathname,
  isAdmin,
  isApprovedCreator,
  last,
}: PortalAccessState & { pathname: string; last: PortalView | null }): PortalView {
  if (!isAdmin) return "creator";
  if (!isApprovedCreator) return "admin";
  if (isSharedPage(pathname)) return last ?? "creator";
  return under(pathname, "/admin") ? "admin" : "creator";
}

/** Returns the navigation groups of one view, as this user may see them. */
export function getVisibleNavGroups({
  view,
  isAdmin,
  isApprovedCreator,
  navPermission,
  isSuperAdmin = false,
  brandEntry = null,
}: {
  view: PortalView;
  isAdmin: boolean;
  isApprovedCreator: boolean;
  navPermission: boolean;
  /** an admin without a working brand: the way to join / finish / check their own brand */
  brandEntry?: BrandEntry | null;
  /** a Wadzzo (root-platform) admin: also sees platform management */
  isSuperAdmin?: boolean;
}): NavGroup[] {
  if (isAdmin && view === "admin")
    return [
      ...(!isApprovedCreator && brandEntry ? [brandEntryGroup(brandEntry)] : []),
      ...adminNavFor(isSuperAdmin),
    ];
  const allowed = (i: NavItem) => !i.gated || navPermission;
  return BRAND_NAV.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter(
    (g) => g.items.length,
  );
}
