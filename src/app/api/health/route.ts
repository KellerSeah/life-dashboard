import { getEnv } from "@/lib/env";
import { pingDatabase } from "@/lib/db";

/**
 * Health check for the process manager, the monitor and the tunnel.
 * Public (no session), so it reveals nothing: a status word per check, no
 * versions, hosts, timings or error text. The database check is `select 1`
 * as the restricted app role, which can't read any table, with a 3 s limit.
 *
 * Requests that came through Cloudflare (they carry CF-Connecting-IP, which
 * Cloudflare always sets) get the app check only, so outsiders can't make
 * the server query the database. The local monitor calls 127.0.0.1 directly
 * and gets the database check too.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export async function GET(req: Request) {
  if (req.headers.has("cf-connecting-ip")) return Response.json({ status: "ok" }, { headers: NO_STORE });
  if (!getEnv()) return Response.json({ status: "unconfigured" }, { status: 503, headers: NO_STORE });
  const db = await pingDatabase();
  return Response.json(
    { status: db ? "ok" : "degraded", app: "ok", database: db ? "ok" : "unreachable" },
    { status: db ? 200 : 503, headers: NO_STORE },
  );
}
