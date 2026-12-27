/**
 * Where the client's IP address comes from, set by CLIENT_IP_SOURCE to match
 * the proxy in front of the app. Only a header the proxy *overwrites* can be
 * trusted; anything the browser sends itself can be forged to dodge the
 * per-IP limits.
 *
 * - `cloudflare`: CF-Connecting-IP. Cloudflare sets it on every request, and
 *   the app only listens on 127.0.0.1, so requests can only arrive through
 *   cloudflared. Use this for a Cloudflare Tunnel setup.
 * - `x-real-ip`: a reverse proxy (e.g. nginx) that overwrites X-Real-IP.
 * - `x-forwarded-for`: the **last** entry, which is the one added by the
 *   single trusted proxy in front of the app (earlier entries are
 *   client-controlled). Use only with exactly one proxy.
 * - `none` (default): no per-IP limiting key; every request shares one
 *   bucket ("unknown"). Per-email and per-user limits still apply.
 */
export type ClientIpSource = "cloudflare" | "x-real-ip" | "x-forwarded-for" | "none";

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}$/;
const IPV6 = /^[0-9a-f:.]{2,45}$/i;
const validIp = (v: string | null | undefined): string | null => {
  const ip = v?.trim();
  if (!ip) return null;
  if (IPV4.test(ip) && ip.split(".").every((n) => Number(n) <= 255)) return ip;
  if (ip.includes(":") && IPV6.test(ip)) return ip.toLowerCase();
  return null;
};

export function pickClientIp(get: (name: string) => string | null, source: string | undefined): string {
  switch (source) {
    case "cloudflare":
      return validIp(get("cf-connecting-ip")) ?? "unknown";
    case "x-real-ip":
      return validIp(get("x-real-ip")) ?? "unknown";
    case "x-forwarded-for":
      return validIp(get("x-forwarded-for")?.split(",").at(-1)) ?? "unknown";
    default:
      return "unknown";
  }
}
