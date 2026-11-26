"use client";

import { SessionProvider } from "next-auth/react";
import { ThemeProvider } from "next-themes";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import { DialogProfileSync } from "~/components/shell/dialog-profile-sync";
import { WelcomeGate } from "~/components/welcome/welcome-gate";
import { SharedThemeSync, THEME_STORAGE_KEY } from "~/components/shell/shared-theme-sync";
import { TRPCReactProvider } from "~/trpc/provider";
import { platformBranding } from "@wadzzo/platform/branding";

// the wallet package's global dialogs (sign-in, wallet connect) and the toast container. Browser-only.
const WalletPopups = dynamic(
  () => import("@wadzzo/wallet").then((mod) => mod.ConnectWalletPopups),
  { ssr: false },
);

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <ThemeProvider
        attribute="class"
        themes={["light", "dark", "contrast"]}
        defaultTheme="dark"
        enableSystem
        storageKey={THEME_STORAGE_KEY}
        disableTransitionOnChange
      >
        <SharedThemeSync />
        <TRPCReactProvider>
          {children}
          <WalletPopups
            className="font-sans"
            requireEmailVerification={platformBranding.auth.requireEmailVerification}
          />
          <DialogProfileSync />
          {/* The welcome window, once per account after sign-in. */}
          <WelcomeGate />
        </TRPCReactProvider>
      </ThemeProvider>
    </SessionProvider>
  );
}
