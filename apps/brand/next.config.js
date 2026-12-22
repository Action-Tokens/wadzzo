/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import analyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = analyzer({
  enabled: process.env.ANALYZE === "true",
});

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
    "@wadzzo/ai",
    "@wadzzo/db",
    "@wadzzo/errors",
    "@wadzzo/platform",
    "@wadzzo/stellar",
    "@wadzzo/ui",
    "@wadzzo/utils",
    "@wadzzo/wallet",
  ],
  reactStrictMode: true,
  /** Dev only: lets the portal be opened at 127.0.0.1 too (a second, signed-out session next to localhost). */
  allowedDevOrigins: ["127.0.0.1"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
      {
        protocol: "http",
        hostname: "**",
      },
    ],
  },

  /** Old portal URLs → their new homes (bookmarks keep working). */
  async redirects() {
    return [
      { source: "/map", destination: "/pins", permanent: true },
      { source: "/pin-manage", destination: "/pins/manage", permanent: true },
      { source: "/report", destination: "/reports", permanent: true },
      { source: "/report/:id", destination: "/reports/:id", permanent: true },
      { source: "/create", destination: "/onboarding", permanent: true },
      {
        source: "/admin/collection-report",
        destination: "/admin/reports",
        permanent: true,
      },
      {
        source: "/admin/collection-report/:id",
        destination: "/admin/reports/:id",
        permanent: true,
      },
      { source: "/admin", destination: "/admin/maps", permanent: false },
      // Trails became hunts (docs/hunts).
      { source: "/pins/trails", destination: "/pins?hunts=1", permanent: true },
      // Hunts are made in a card on the map (docs/hunts): their old pages open it.
      { source: "/pins/hunts", destination: "/pins?hunts=1", permanent: true },
      { source: "/pins/hunts/new", destination: "/pins?hunt=new", permanent: true },
      { source: "/pins/hunts/:id", destination: "/pins?hunt=:id", permanent: true },
      { source: "/admin/trails", destination: "/admin/hunts", permanent: true },
    ];
  },

  async rewrites() {
    return [
      {
        source: "/.well-known/stellar.toml",
        destination: "/api/toml",
        // persistance: true
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Credentials", value: "true" },
          {
            key: "Access-Control-Allow-Origin",
            value: "https://main.d20qrrwbkiopzh.amplifyapp.com",
          }, // replace this your actual origin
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

export default withBundleAnalyzer(config);
