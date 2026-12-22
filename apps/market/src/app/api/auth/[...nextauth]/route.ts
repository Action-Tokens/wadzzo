import NextAuth from "next-auth";

import { authOptions, withSandboxCookies } from "@wadzzo/auth";

// next-auth v4 types its route-handler form loosely (any): give it the App Router shape here.
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const nextAuthHandler: (req: Request, ctx: unknown) => Promise<Response> = NextAuth(authOptions);

// On v0 sandbox hosts only: partitioned cross-site cookies so sign-in works in the preview iframe.
const handler = withSandboxCookies(nextAuthHandler);

export { handler as GET, handler as POST };
