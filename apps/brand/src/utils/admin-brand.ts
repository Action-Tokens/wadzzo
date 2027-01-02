import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext } from "react";

/** On an admin's brand page: the brand it is about, and whether calls are made as that brand. */
export type AdminBrand = {
  id: string;
  image: string | null;
  /** False for the admin's own brand, which needs nobody to act for it. */
  acting: boolean;
};
export const AdminBrandContext = createContext<AdminBrand | null>(null);
export const useAdminBrand = () => useContext(AdminBrandContext);

/** Whose page this is: the brand an admin works on, or the signed-in brand. */
export function useActorId(): string | undefined {
  const brand = useAdminBrand();
  const session = useSession();
  return brand?.id ?? session.data?.user.id;
}

/** A brand page's address in the Admin view; the map's own pages are on the admin map. */
export function adminHref(path: string, brandId?: string): string {
  const [page = "", query = ""] = path.split("?");
  const onMap = {
    "/pins": "",
    "/pins/new": "new=pin",
    "/pins/hotspots/new": query.includes("template=") ? "new=hotspot" : "draw=1",
  }[page];
  if (onMap === undefined) return `/admin${path}`;
  // Just going to the map keeps every picked brand; starting something there is for this one.
  const work = [onMap, query].filter(Boolean);
  const qs = [work.length > 0 && brandId && `brand=${encodeURIComponent(brandId)}`, ...work]
    .filter(Boolean)
    .join("&");
  return qs ? `/admin/maps?${qs}` : "/admin/maps";
}

/** Links inside a page both views have: as written, or its address in the Admin view. */
export function useHref(): (path: string) => string {
  const inAdmin = useInAdmin();
  const brandId = useAdminBrand()?.id;
  return useCallback((path) => (inAdmin ? adminHref(path, brandId) : path), [inAdmin, brandId]);
}

export const useInAdmin = () => (usePathname() ?? "").startsWith("/admin/");
