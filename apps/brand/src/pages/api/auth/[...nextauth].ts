import type { NextApiHandler } from "next";
import NextAuth from "next-auth";

import { authOptions, withSandboxCookiesPages } from "@wadzzo/auth";

// next-auth v4 types its API-route form loosely (any): give it the Pages Router shape here.
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const nextAuthHandler: NextApiHandler = NextAuth(authOptions);

// On v0 sandbox hosts only: partitioned cross-site cookies so sign-in works in the preview iframe.
export default withSandboxCookiesPages(nextAuthHandler);
