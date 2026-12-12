import type { GetServerSidePropsContext } from "next";
import { getServerSession, type NextAuthOptions, type Session } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";

import type { WadzzoSessionUser } from "@wadzzo/wallet/shared";

import { authorizeCredentials } from "./authorize-credentials";
import { sharedSessionCookie } from "./session-cookie";

/** NextAuth options shared by every app: JWT sessions carrying the wallet type. */
export const authOptions: NextAuthOptions = {
  callbacks: {
    // A token whose user is gone gives an empty session, which the browser reads as signed out.
    session: ({ session, token }) =>
      token.sub
        ? {
            ...session,
            user: {
              ...session.user,
              id: token.sub,
              walletType: token.walletType,
              emailVerified: token.emailVerified,
            },
          }
        : ({} as Session),
    jwt: ({ user, token }) => {
      const signedIn = user as WadzzoSessionUser | undefined;
      if (signedIn) {
        token.walletType = signedIn.walletType;
        token.emailVerified = signedIn.emailVerified;
      }
      return token;
    },
  },
  session: { strategy: "jwt" },
  cookies: sharedSessionCookie,
  providers: [
    CredentialsProvider({
      type: "credentials",
      credentials: {},
      authorize: (credentials) =>
        authorizeCredentials(credentials) as Promise<WadzzoSessionUser | null>,
    }),
  ],
};

/**
 * The signed-in session, from anywhere on the server. Pages-router code passes
 * its `{ req, res }`; App Router code and server components pass nothing.
 */
export function getServerAuthSession(context?: {
  req: GetServerSidePropsContext["req"];
  res: GetServerSidePropsContext["res"];
}) {
  return context
    ? getServerSession(context.req, context.res, authOptions)
    : getServerSession(authOptions);
}
