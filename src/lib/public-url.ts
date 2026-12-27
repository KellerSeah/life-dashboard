/**
 * Absolute URL for a redirect to one of our own pages.
 *
 * Self-hosted behind Cloudflare Tunnel, the standalone server only knows the
 * address it binds to, so `req.url` is `http://localhost:3000/…` whatever the
 * visitor typed. A redirect built from it would send the browser to
 * localhost. When SITE_URL is configured (production), redirects use its
 * origin instead; otherwise (local development) the request URL is right.
 *
 * `path` must be a same-site relative path (callers pass constants or
 * `safeNextPath` output), so this can't become an open redirect.
 */
export function publicUrl(path: string, requestUrl: string, siteUrl?: string): URL {
  return new URL(path, siteUrl ? new URL(siteUrl).origin : requestUrl);
}
