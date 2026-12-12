import type { GetServerSidePropsContext } from "next";
import { getToken } from "next-auth/jwt";

import { sessionCookieName } from "./session-cookie";

/**
 * The signed-in user's JWT from a request, read from the cookie NextAuth wrote (its default name,
 * the shared one, or the local-development one). Use this instead of calling `getToken` directly,
 * which only knows the default name.
 */
export function getSessionToken(req: GetServerSidePropsContext["req"]) {
  return getToken({ req, cookieName: sessionCookieName });
}
