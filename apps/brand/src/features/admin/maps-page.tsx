"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { useSelectCreatorStore } from "~/components/store/creator-selection-store";
import MapView from "~/features/pins/map-view";
import { useAdminBrands } from "~/store/admin-brands";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";
import { Store } from "lucide-react";

/**
 * Admin › Map: the map of the brands chosen at the bottom of the Admin menu.
 *
 * One brand: its map exactly as the brand has it (the brand Map, acting for it): its pins,
 * hotspots, hunts and layers, and what is made here is made for it. Several: all their pins,
 * hotspots and hunts together, and a new pin or hotspot is made once for each of them.
 * A link with `?brand=<id>` (the map editor's way back, a creator's page) chooses that brand.
 */
export default function AdminMapsPage() {
  const router = useRouter();
  const pathname = usePathname() ?? "/admin/maps";
  const search = useSearchParams();
  const { all, picked, setPick, loading } = useAdminBrands();
  const { data: stored, setData: setStored } = useSelectCreatorStore();

  const linked = search?.get("brand");
  useEffect(() => {
    if (!linked || !all) return;
    if (all.some((b) => b.id === linked)) setPick([linked]);
    const rest = new URLSearchParams(search?.toString());
    rest.delete("brand");
    const qs = rest.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [linked, all, search, pathname, router, setPick]);

  // The admin New pin and New hotspot pages start from the same brand.
  const lead = picked[0];
  useEffect(() => {
    if (lead && stored?.id !== lead.id) setStored(lead);
  }, [lead, stored?.id, setStored]);

  return (
    <div className="relative h-[calc(100dvh-4rem-4rem-var(--safe-bottom))] w-full overflow-hidden lg:h-dvh">
      {lead && !linked ? (
        // A fresh map per choice: its own pins, framing, layer and builder state.
        <MapView
          key={picked.map((b) => b.id).join()}
          brand={lead}
          brands={picked.length > 1 ? picked : undefined}
        />
      ) : loading || linked ? (
        <CenteredSpinner />
      ) : (
        <div className="p-6">
          <EmptyState
            icon={Store}
            title="No brands yet"
            description="Approved brands show up here with their maps."
          />
        </div>
      )}
    </div>
  );
}
