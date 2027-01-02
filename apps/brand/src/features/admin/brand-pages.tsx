"use client";

import { Store } from "lucide-react";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { useMemo, type ReactNode } from "react";

import { cn } from "@wadzzo/ui/lib/cn";
import { Avatar } from "@wadzzo/ui/patterns/person";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";

import { useAdminBrandPick, useAdminBrands } from "~/store/admin-brands";
import { TRPCReactProvider } from "~/trpc/provider";
import { AdminBrandContext } from "~/utils/admin-brand";
import { api } from "~/utils/api";

/** The pages with a list: the brand can be changed there, not in the middle of a form. */
const LISTS = new Set([
  "/admin/events",
  "/admin/pins/templates",
  "/admin/pins/studio",
  "/admin/redeem",
  "/admin/posts",
  "/admin/bounties",
  "/admin/stores",
  "/admin/membership",
]);

/**
 * Around the brand's own pages in the Admin view (docs/admin-brand-pages): the same pages, worked
 * as one of the brands chosen at the bottom of the Admin menu. With several chosen, tabs on top
 * say whose page it is.
 */
export function AdminBrandPages({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const session = useSession();
  const { picked, loading } = useAdminBrands();
  const { focus, setFocus } = useAdminBrandPick();
  const brand = picked.find((b) => b.id === focus) ?? picked[0];
  const me = session.data?.user.id;

  const value = useMemo(
    () => (brand ? { id: brand.id, image: brand.profileUrl, acting: brand.id !== me } : null),
    [brand, me],
  );

  if (loading || session.status === "loading") return <CenteredSpinner />;
  if (!brand || !value) return <NoBrands />;

  return (
    <AdminBrandContext.Provider value={value}>
      {picked.length > 1 &&
        (LISTS.has(pathname) ? (
          <div
            role="radiogroup"
            aria-label="Brand"
            className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-4 sm:px-6"
          >
            {picked.map((b) => (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={b.id === brand.id}
                onClick={() => setFocus(b.id)}
                className={cn(
                  "flex h-9 shrink-0 items-center gap-2 rounded-full border-2 pr-3.5 pl-1 text-sm font-semibold transition-colors",
                  b.id === brand.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card border-foreground/10 hover:border-foreground/30",
                )}
              >
                <Avatar src={b.profileUrl} name={b.name} className="bg-card size-6 text-[10px]" />
                {b.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground px-4 pt-4 text-sm sm:px-6">
            For <strong className="text-foreground">{brand.name}</strong>
          </p>
        ))}
      {value.acting ? (
        <TRPCReactProvider key={brand.id} actingBrand={brand.id}>
          <MayAct>{children}</MayAct>
        </TRPCReactProvider>
      ) : (
        children
      )}
    </AdminBrandContext.Provider>
  );
}

function NoBrands() {
  return (
    <div className="p-6">
      <EmptyState
        icon={Store}
        title="No brands yet"
        description="Approved brands show up here with their pages."
      />
    </div>
  );
}

/** Around an Admin page that lists the chosen brands' things: nothing to wait for without a brand. */
export function NeedsBrand({ children }: { children: ReactNode }) {
  const { picked, loading } = useAdminBrands();
  if (loading) return <CenteredSpinner />;
  return picked.length ? children : <NoBrands />;
}

/** Some brands can't be worked on (their account is an admin itself): say so once, not per list. */
function MayAct({ children }: { children: ReactNode }) {
  const me = api.fan.creator.meCreator.useQuery(undefined, { retry: false });
  if (me.isPending) return <CenteredSpinner />;
  if (me.isError)
    return (
      <div className="p-6">
        <EmptyState icon={Store} title="Can't open this page" description={me.error.message} />
      </div>
    );
  return children;
}
