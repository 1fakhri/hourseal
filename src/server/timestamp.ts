// Time-stamping for /api/seal: try each TSA in order (FreeTSA, then DigiCert); a reply counts only
// when it passes every check BEFORE anything is stored: granted, imprint = our hash (SHA-256),
// nonce = ours, and a full offline signature + chain check against the bundled certificates.
//
// FreeTSA asks for at most 1 request per second. The pace is a shared counter in Postgres (the
// limiter table, 1 point per 1 s window, so it holds across serverless instances) with an
// in-process memory limiter as insurance when Postgres is unreachable. A request that finds the
// window taken waits for the next window (up to ~1 s), and goes straight to DigiCert if it is
// still taken. Fixed windows: two requests can land just either side of a window boundary.
import { RateLimiterRes, type RateLimiterAbstract } from "rate-limiter-flexible";
import { bytesToBase64 } from "@/lib/tsa/bytes";
import { requestTimestamp, TsaError, type TsaErrorCode } from "@/lib/tsa/request";
import { verifyTimestamp } from "@/lib/tsa/verify";
import type { TsaTrust } from "@/lib/tsa/certs";

export type Stamp = { tsr: Uint8Array; tsa: string; tsaTime: Date; url: string };
export type Timestamper = (sha256Hex: string) => Promise<Stamp>;

export type TsaTarget = { url: string; pace?: () => Promise<boolean> };
export type TimestamperOptions = {
  tsas: TsaTarget[];
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  nonce?: () => Uint8Array; // tests only: replay a recorded reply
  trust?: TsaTrust[];
  log?: (line: Record<string, unknown>) => void;
};

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "invalid";
  }
};

export function createTimestamper(o: TimestamperOptions): Timestamper {
  return async (sha256Hex) => {
    for (const t of o.tsas) {
      const t0 = Date.now();
      const note = (outcome: TsaErrorCode | "ok" | "paced" | "invalid") => o.log?.({ tsa: hostOf(t.url), outcome, ms: Date.now() - t0 });
      if (t.pace && !(await t.pace().catch(() => false))) {
        note("paced");
        continue;
      }
      try {
        const r = await requestTimestamp(t.url, sha256Hex, {
          fetch: o.fetch,
          timeoutMs: o.timeoutMs,
          maxBytes: o.maxBytes,
          nonce: o.nonce?.(),
        });
        const v = await verifyTimestamp(bytesToBase64(r.tsr), sha256Hex, { trust: o.trust });
        if (!v.ok || !v.tsaTime || !v.tsa || v.tsaTime.getTime() !== r.genTime.getTime()) {
          note("invalid");
          continue;
        }
        note("ok");
        return { tsr: r.tsr, tsa: v.tsa, tsaTime: v.tsaTime, url: t.url };
      } catch (e) {
        note(e instanceof TsaError ? e.code : "network");
      }
    }
    throw new TsaError("network", "no time-stamp authority answered");
  };
}

/**
 * true when this request may call the paced TSA now. Waits once for the next window when it is
 * no more than maxWaitMs away; false when still busy or when the limiter store fails.
 */
export function createPacer(
  limiter: RateLimiterAbstract,
  o: { key: string; maxWaitMs?: number; sleep?: (ms: number) => Promise<void> },
): () => Promise<boolean> {
  const maxWait = o.maxWaitMs ?? 1_100;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await limiter.consume(o.key, 1);
        return true;
      } catch (e) {
        if (!(e instanceof RateLimiterRes)) return false;
        if (attempt > 0 || e.msBeforeNext > maxWait) return false;
        await sleep(e.msBeforeNext + 5);
      }
    }
    return false;
  };
}
