import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
if (basePath !== "" && basePath !== "/projectowl") {
  throw new Error("NEXT_PUBLIC_BASE_PATH must be empty or /projectowl");
}
const hubOrigin = process.env.ITRENIA_HUB_ORIGIN;
if (hubOrigin) {
  const origin = new URL(hubOrigin);
  if (origin.origin !== hubOrigin || origin.protocol !== "https:" || origin.hostname === "itrenia.com") {
    throw new Error("ITRENIA_HUB_ORIGIN must be the direct HTTPS Hub deployment origin, not itrenia.com");
  }
}

const nextConfig: NextConfig = {
  basePath,
  // `npm run demo` loads PGlite (Postgres-in-WASM) on the server; bundling
  // breaks its WASM asset lookup, so Node requires it as-is.
  serverExternalPackages: ["@electric-sql/pglite"],
  // The demo is for walking the design at phone size; Next's dev badge sits
  // on top of the nav's Home tab.
  devIndicators: process.env.OWL_DEMO === "1" ? false : undefined,
  // Lets the demo be shared through an ngrok tunnel: the dev server otherwise
  // refuses dev assets and HMR requested from another hostname.
  allowedDevOrigins: process.env.OWL_DEMO === "1" ? ["*.ngrok-free.app", "*.ngrok-free.dev", "*.ngrok.app", "*.ngrok.dev"] : undefined,
  async rewrites() {
    if (!hubOrigin || !basePath) return [];
    // Keep the existing Vercel domain. Hub deploys independently on Pages.
    // Reserve Owl's namespace, including unknown Owl paths (which should 404).
    return { beforeFiles: [{
      source: "/:path((?!projectowl(?:/|$)).*)",
      destination: `${hubOrigin}/:path`,
      basePath: false,
    }], afterFiles: [], fallback: [] };
  },
  /**
   * Cache-busting token for the service worker, fixed at build time.
   *
   * sw.js lives in public/ so the bundler never touches it and it can't read
   * env vars — it takes this value from its own registration URL instead
   * (see AppShell). Read here from the plain VERCEL_GIT_COMMIT_SHA, which is
   * always present during a Vercel build, rather than its NEXT_PUBLIC_
   * counterpart, which only exists if "Automatically expose System
   * Environment Variables" happens to be on.
   *
   * The timestamp fallback covers self-hosted builds: a new build should get
   * a new cache either way.
   */
  env: {
    NEXT_PUBLIC_SW_VERSION:
      process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) ?? `build-${Date.now()}`,
  },
  // PWA-friendly: allow large image uploads (10MB)
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
  async redirects() {
    return [
      {
        source: "/transactions/new/scan",
        destination: "/transactions/new",
        permanent: true,
      },
      {
        source: "/transactions/new/manual",
        destination: "/transactions/new",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
