import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/security-headers";
import { getEnv } from "@/lib/env";
import { publicUrl } from "@/lib/public-url";

export const dynamic = "force-dynamic";

/**
 * PKCE callback for email links (password recovery). The one-time code is
 * exchanged server-side; it only works in the browser that requested it.
 * `next` is restricted to same-site relative paths (no open redirect).
 */
export async function GET(req: NextRequest) {
  const to = (path: string) => NextResponse.redirect(publicUrl(path, req.url, getEnv()?.SITE_URL));
  const code = req.nextUrl.searchParams.get("code");
  const next = safeNextPath(req.nextUrl.searchParams.get("next"), "/");
  if (!code || code.length > 512) return to("/login?reason=link-expired");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return to("/login?reason=link-expired");
  return to(next);
}
