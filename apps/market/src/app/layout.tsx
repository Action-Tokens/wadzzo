// Fonts come with the platform theme (packages/platform/themes/<slug>/poster.css).
import "~/styles/globals.css";
import "~/styles/platform-theme.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { env } from "~/env";

import { HolidayEffects } from "@wadzzo/ui/components/holiday-effects";
import { sharedThemeSeedScript } from "@wadzzo/ui/lib/shared-theme";

import { THEME_STORAGE_KEY } from "~/components/shell/theme-storage-key";

import { Providers } from "./providers";
import { platformBranding } from "@wadzzo/platform/branding";

const site = env.NEXT_PUBLIC_SITE;

export const metadata: Metadata = {
  metadataBase: new URL(env.NEXT_PUBLIC_URL),
  title: {
    default: `${site} — Collect drops from the brands you love`,
    template: `%s · ${site}`,
  },
  description: env.NEXT_PUBLIC_DESC,
  applicationName: site,
  icons: { icon: platformBranding.assets.favicon },
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: site,
    images: [platformBranding.assets.logo],
  },
  twitter: { card: "summary_large_image" },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#10160e",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: next-themes sets the class before hydration.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The theme shared across Wadzzo sites, copied in before next-themes reads its key. */}
        <script dangerouslySetInnerHTML={{ __html: sharedThemeSeedScript(THEME_STORAGE_KEY) }} />
      </head>
      <body>
        <Providers>{children}</Providers>
        <HolidayEffects />
      </body>
    </html>
  );
}
