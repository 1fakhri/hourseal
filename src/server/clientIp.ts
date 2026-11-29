import "server-only";
// Client IP for rate limiting (security-recipes §2).
//
// On Vercel: `x-real-ip`. Vercel's edge sets this header from the TCP connection and overwrites any
// value a client sends (Vercel docs, "Request headers": x-real-ip / x-forwarded-for are overwritten
// to prevent IP spoofing), so it is the platform's own field, not client input.
// Behind our own proxy (not Vercel): set TRUSTED_PROXY_HOPS to the number of proxies we run; the
// entry that many hops from the right of X-Forwarded-For is the first one a proxy of ours wrote.
// Anywhere else (local dev): forwarding headers are client input and are ignored.
// Never the leftmost X-Forwarded-For entry: the client writes that one.
import { isIP } from "node:net";

type EnvLike = Record<string, string | undefined>;

const valid = (v: string | null | undefined): string | null => {
  const s = v?.trim();
  return s && isIP(s) ? s : null;
};

export function clientIp(req: Request, envSrc: EnvLike = process.env): string {
  if (envSrc.VERCEL === "1") return valid(req.headers.get("x-real-ip")) ?? "unknown";

  const hops = Number(envSrc.TRUSTED_PROXY_HOPS ?? "");
  if (Number.isInteger(hops) && hops > 0) {
    const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return chain.length >= hops ? (valid(chain[chain.length - hops]) ?? "unknown") : "unknown";
  }

  return "127.0.0.1";
}
