/**
 * The client-side entrypoint for the tRPC API (App Router).
 *
 * `api` keeps its name and shape (`api.x.y.useQuery()`), so every existing
 * call site works unchanged; `TRPCReactProvider` (mounted once in the root
 * layout) supplies the query client and links.
 */
import { type inferRouterInputs, type inferRouterOutputs } from "@trpc/server";
import { createTRPCReact } from "@trpc/react-query";

import { type AppRouter } from "@wadzzo/api/brand/router";

/**
 * For `useMutation({ meta: KEEP_PAGE })`: a change that alters nothing on the page (sending
 * the assistant a message) skips the refresh of every query below. Waiting for that refresh
 * kept the chat's "sending" bubble up next to the saved message: it showed twice.
 */
export const KEEP_PAGE = { refreshAll: false } as const;

export function refreshesAll(meta: Record<string, unknown> | undefined): boolean {
  return meta?.refreshAll !== false;
}

export const api = createTRPCReact<AppRouter>({
  overrides: {
    useMutation: {
      /**
       * Every successful mutation refreshes all queries (same behaviour the
       * portal has always had). Runs the mutation's own onSuccess first, so a
       * redirect inside it happens before the refetch flashes stale content.
       */
      async onSuccess(opts) {
        await opts.originalFn();
        if (refreshesAll(opts.meta)) await opts.queryClient.invalidateQueries();
      },
    },
  },
});

/** @example type HelloInput = RouterInputs['example']['hello'] */
export type RouterInputs = inferRouterInputs<AppRouter>;

/** @example type HelloOutput = RouterOutputs['example']['hello'] */
export type RouterOutputs = inferRouterOutputs<AppRouter>;
