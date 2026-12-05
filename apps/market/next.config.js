/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation.
 */

/** @type {import("next").NextConfig} */
const config = {
  // Browser bundles read the platform from here (see @wadzzo/platform/branding).
  env: { NEXT_PUBLIC_PLATFORM_SLUG: process.env.PLATFORM_SLUG ?? "wadzzo" },
  transpilePackages: [
    // Bundled, not loaded as externals: firebase-admin -> jwks-rsa -> jose is ES-module only
    // and an external require() of it fails on Node versions without require(esm).
    "firebase-admin",
    "jwks-rsa",
    "jose",
    "three",
    "@wadzzo/db",
    "@wadzzo/errors",
    "@wadzzo/platform",
    "@wadzzo/stellar",
    "@wadzzo/ui",
    "@wadzzo/utils",
    "@wadzzo/wallet",
  ],
  reactStrictMode: true,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
  },

  /** Old fan-app URLs → their new homes (bookmarks and shared links keep working). */
  async redirects() {
    return [
      { source: "/assets", destination: "/collection", permanent: true },
      { source: "/fans/home", destination: "/feed", permanent: true },
      { source: "/fans/posts/:id", destination: "/posts/:id", permanent: true },
      { source: "/bounty", destination: "/bounties", permanent: true },
      { source: "/bounty/:id", destination: "/bounties/:id", permanent: true },
      { source: "/walletBalance", destination: "/wallet", permanent: true },
      { source: "/recharge", destination: "/wallet", permanent: true },
      {
        source: "/notification",
        destination: "/notifications",
        permanent: true,
      },
      { source: "/me", destination: "/settings", permanent: true },
      { source: "/music/:path*", destination: "/marketplace", permanent: true },
      // Brand pages moved from /creator(s) to /brands.
      { source: "/creators", destination: "/brands", permanent: true },
      { source: "/creator", destination: "/brands", permanent: true },
      { source: "/creator/:key", destination: "/brands/:key", permanent: true },
    ];
  },

  async rewrites() {
    return [{ source: "/.well-known/stellar.toml", destination: "/api/toml" }];
  },

  async headers() {
    return [
      {
        // The legacy REST endpoints (/api/game/*) are called by the old mobile app.
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Credentials", value: "true" },
          {
            key: "Access-Control-Allow-Origin",
            value: "https://main.d20qrrwbkiopzh.amplifyapp.com",
          },
          {
            key: "Access-Control-Allow-Methods",
            value: "GET,DELETE,PATCH,POST,PUT,OPTIONS",
          },
          {
            key: "Access-Control-Allow-Headers",
            value:
              "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version",
          },
        ],
      },
    ];
  },
};

export default config;
