import type { GetServerSidePropsContext } from "next";
import type { Session } from "next-auth";

import { getServerAuthSession } from "@wadzzo/auth";
import type { Db, Platform } from "@wadzzo/db";
import { db } from "@wadzzo/db/server";
import type { ErrorCode } from "@wadzzo/errors";
import { getCurrentPlatform } from "@wadzzo/platform/server";

/** What every procedure can rely on. */
export interface TrpcContext {
  session: Session | null;
  /** The white-label platform this deployment serves. */
  platform: Platform;
  db: Db;
  /** Set when an admin's page acts for a brand: `session` is the brand's (brand/acting.ts). */
  acting?: Acting;
}

/** What a request made as a brand may do. */
export interface Acting {
  /** The admin behind it. */
  actorId?: string;
  allows: (path: string) => boolean;
  /** Why nothing may be called at all. */
  refused?: { code: ErrorCode; message: string };
  /** Called after each change that worked. */
  onChange?: (path: string) => Promise<void>;
}

/** A context from a session and platform already in hand (tests, server-side callers). */
export const createInnerTrpcContext = (
  options: Pick<TrpcContext, "session" | "platform">,
): TrpcContext => ({
  session: options.session,
  platform: options.platform,
  db,
});

/**
 * The context of a request. Pages-router API routes pass their `{ req, res }`;
 * App Router handlers pass nothing (the session comes from the request cookies).
 */
export async function createTrpcContext(request?: {
  req: GetServerSidePropsContext["req"];
  res: GetServerSidePropsContext["res"];
}): Promise<TrpcContext> {
  const [session, platform] = await Promise.all([
    getServerAuthSession(request),
    getCurrentPlatform(),
  ]);
  return createInnerTrpcContext({ session, platform });
}
