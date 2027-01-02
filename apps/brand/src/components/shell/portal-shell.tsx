"use client";

import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";

import { AgentChat } from "~/features/agent/agent-chat";
import { chatPlacement } from "~/features/agent/placement";
import { isFullScreenRoute } from "~/features/maps/feature-flag";

import { ADMIN_HOME } from "./access-rules";
import { AdminGate, CreatorGate, MapEditorGate, OnboardingGate, SignInScreen } from "./gates";
import { MobileTabBar, MobileTopBar } from "./mobile-nav";
import { PortalMark, Sidebar } from "./sidebar";
import { usePortalAccess } from "./use-portal-access";
import { usePortalView } from "./use-portal-view";
import { UserMenu } from "./user-menu";

const COLLAPSE_KEY = "wadzzo.sidebar.collapsed";
/** The saved choice only changes through our own toggle, so there's nothing to subscribe to. */
const subscribeNever = () => () => undefined;

/** Pages a brand can open before approval without submitting onboarding (settings). */
const UNGATED = ["/settings"];

/**
 * The one layout for the whole portal: sidebar on desktop, top bar + tab bar
 * on phones, and the sign-in / brand-approval / admin gates in front of the
 * page. The shell renders immediately and stays put while pages load, so
 * navigation never jumps.
 */
export function PortalShell({ children }: { children: ReactNode }) {
  const access = usePortalAccess();
  const pathname = usePathname() ?? "";
  const view = usePortalView({ isAdmin: access.isAdmin, isApprovedCreator: access.approved });
  // The sidebar starts expanded on the server and first client render, then
  // takes the saved choice — read once storage is available.
  const collapsedSaved = useSyncExternalStore(
    subscribeNever,
    () => {
      try {
        return localStorage.getItem(COLLAPSE_KEY) === "1";
      } catch {
        return false;
      }
    },
    () => false,
  );
  const [override, setOverride] = useState<boolean | null>(null);
  const collapsed = override ?? collapsedSaved;
  const toggle = () => {
    const next = !collapsed;
    setOverride(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  };

  if (access.session.status === "loading")
    return <CenteredSpinner className="min-h-dvh" label="Signing you in" />;
  if (!access.signedIn) return <SignInScreen />;

  const isAdminRoute = pathname.startsWith("/admin");
  const isOnboardingRoute = pathname === "/onboarding" || pathname.startsWith("/onboarding/");

  if (isOnboardingRoute) {
    return (
      <div className="bg-background flex min-h-dvh flex-col">
        <header className="side-scope bg-side text-side-ink sticky top-0 z-30 flex h-16 items-center justify-between px-4 sm:px-8">
          <PortalMark href="/onboarding" tagline="brand onboarding" />
          <UserMenu compact />
        </header>
        <main className="min-w-0 flex-1">
          <OnboardingGate access={access}>{children}</OnboardingGate>
        </main>
      </div>
    );
  }

  // The map editor (docs/map-editor D11) and the hunt map maker: no sidebar, mobile nav or header,
  // and open to platform admins as well as approved brands.
  if (isFullScreenRoute(pathname))
    return (
      <main className="bg-background h-dvh w-dvw overflow-hidden">
        <MapEditorGate access={access}>{children}</MapEditorGate>
      </main>
    );

  const page = isAdminRoute ? (
    <AdminGate access={access}>{children}</AdminGate>
  ) : UNGATED.some((p) => pathname === p || pathname.startsWith(p + "/")) ? (
    children
  ) : (
    <CreatorGate access={access}>{children}</CreatorGate>
  );

  const homeHref = view === "admin" ? ADMIN_HOME : "/pins";

  return (
    <div className="bg-background flex min-h-dvh">
      <Sidebar
        view={view}
        homeHref={homeHref}
        collapsed={collapsed}
        onToggle={toggle}
        isAdmin={access.isAdmin}
        navPermission={access.navPermission}
        isApprovedCreator={access.approved}
        isSuperAdmin={access.isSuperAdmin}
        brandEntry={access.brandEntry}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar
          view={view}
          homeHref={homeHref}
          isAdmin={access.isAdmin}
          navPermission={access.navPermission}
          isApprovedCreator={access.approved}
          isSuperAdmin={access.isSuperAdmin}
          brandEntry={access.brandEntry}
        />
        <main className="min-w-0 flex-1">{page}</main>
      </div>
      {/* The brand assistant on every brand page; the map mounts its own (docs/assistant). */}
      {access.approved && view === "creator" && chatPlacement(pathname) === "page" && (
        <AgentChat placement="page" />
      )}
      <MobileTabBar
        view={view}
        isAdmin={access.isAdmin}
        navPermission={access.navPermission}
        isApprovedCreator={access.approved}
        isSuperAdmin={access.isSuperAdmin}
        brandEntry={access.brandEntry}
      />
    </div>
  );
}
