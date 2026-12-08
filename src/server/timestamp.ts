import "server-only";
// Time-stamping for /api/seal: try each TSA in order (DigiCert, then FreeTSA); a reply counts only
// when it passes every check BEFORE anything is stored: granted, imprint = our hash (SHA-256),
// nonce = ours, a full offline signature + chain check against the bundled certificates, and a
// signed time within 5 minutes of the server clock.
//
// DigiCert leads since 8 Dec 2026: FreeTSA has refused every request since 6 Dec (PKIStatus rejection,
// addInfoNotAvailable, "Error during serial number generation.", from Vercel and from a home line alike),
// a fault on its side. It stays as the fallback.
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
  now?: () => number; // server clock (ms); tests only
};

/** A TSA's signed time must be within this of the server clock, or the next TSA is tried. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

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
      const note = (outcome: TsaErrorCode | "ok" | "paced" | "invalid" | "clock", reason?: string) =>
        o.log?.({ tsa: hostOf(t.url), outcome, ...(reason ? { reason } : {}), ms: Date.now() - t0 });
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
        // a backdated (or broken) TSA clock must not be sealed: compare with ours before storing
        if (Math.abs(v.tsaTime.getTime() - (o.now ?? Date.now)()) >= MAX_CLOCK_SKEW_MS) {
          note("clock");
          continue;
        }
        note("ok");
        return { tsr: r.tsr, tsa: v.tsa, tsaTime: v.tsaTime, url: t.url };
      } catch (e) {
        note(e instanceof TsaError ? e.code : "network", e instanceof TsaError ? e.reason : undefined);
      }
    }
    throw new TsaError("network", "no time-stamp authority answered");
  };
}

const FREETSA_HOST = "freetsa.org";

/** The TSAs in order; FreeTSA (and only FreeTSA) goes through the shared 1 request per second pace, wherever it sits. */
export function tsaTargets(primary: string, fallback: string, pace: () => Promise<boolean>): TsaTarget[] {
  return [primary, fallback].map((url) => (hostOf(url) === FREETSA_HOST ? { url, pace } : { url }));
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
