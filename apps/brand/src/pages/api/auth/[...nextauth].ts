import NextAuth from "next-auth";

import { authOptions, withSandboxCookiesPages } from "@wadzzo/auth";

// On v0 sandbox hosts only: partitioned cross-site cookies so sign-in works in the preview iframe.
export default withSandboxCookiesPages(NextAuth(authOptions));
