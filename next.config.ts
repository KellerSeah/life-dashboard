import type { NextConfig } from "next";
import { staticSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Lets a second, isolated instance (e.g. a test server) build into its own folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // Release builds (e.g. a container) set NEXT_OUTPUT=standalone:
  // a self-contained server.js with only the runtime dependencies it needs.
  // Plain `next build` / `next start` keep working for development checks.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // Ship SQL migrations with server functions (used by `npm run db:setup`, not at runtime).
  outputFileTracingIncludes: { "/**/*": ["./drizzle/**/*"] },
  experimental: {
    serverActions: {
      // Largest legitimate payload is a weekly reflection (~25 KB).
      bodySizeLimit: "256kb",
    },
  },
  async headers() {
    // CSP is per-request (nonce) and set in middleware; everything else is static.
    return [{ source: "/:path*", headers: staticSecurityHeaders({ production: process.env.NODE_ENV === "production" }) }];
  },
};

export default nextConfig;
