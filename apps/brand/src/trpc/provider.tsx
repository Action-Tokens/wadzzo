"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchStreamLink, httpLink, loggerLink, splitLink } from "@trpc/client";
import { useState, type ReactNode } from "react";
import superjson from "superjson";

import { api } from "~/utils/api";

/** Sent by an admin's page that works as a brand (packages/api/src/brand/acting.ts). */
const ACTING_HEADER = "x-acting-brand";

const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // The portal is a working tool: don't refetch every time the tab
        // regains focus, but keep data a moment so tab switches are instant.
        refetchOnWindowFocus: false,
        staleTime: 15_000,
      },
    },
  });

const makeApiClient = (actingBrand?: string) => {
  const to = {
    url: "/api/trpc",
    transformer: superjson,
    headers: actingBrand ? { [ACTING_HEADER]: actingBrand } : undefined,
  };
  return api.createClient({
    links: [
      loggerLink({
        enabled: (op) =>
          process.env.NODE_ENV === "development" &&
          op.direction === "down" &&
          op.result instanceof Error,
      }),
      // Stellar balance lookups (wallet.account.*) call Horizon and can take
      // seconds; they go on their own so access checks and page data never
      // wait for them. Everything else is batched.
      splitLink({
        condition: (op) => op.path.startsWith("wallet.account."),
        true: httpLink(to),
        false: httpBatchStreamLink(to),
      }),
    ],
  });
};

/**
 * Query client + tRPC client for the whole app. Created once per browser
 * session (useState), never at module scope, so server renders don't share
 * a cache between requests.
 *
 * With `actingBrand` (an admin's brand pages, features/admin/brand-pages): everything inside is
 * asked as that brand, with a cache of its own so nothing mixes with the admin's. Give it a `key`
 * of the brand, so another brand starts fresh.
 */
export function TRPCReactProvider({
  children,
  actingBrand,
}: {
  children: ReactNode;
  actingBrand?: string;
}) {
  const [queryClient] = useState(makeQueryClient);
  const [trpcClient] = useState(() => makeApiClient(actingBrand));

  return (
    <api.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </api.Provider>
  );
}
