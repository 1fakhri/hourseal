import { describe, expect, it } from "vitest";
import { RateLimiterMemory } from "rate-limiter-flexible";
import { createGuard, ipBucket, LIMITS, SLOW_DOWN_MESSAGE } from "./limits";

const memory = () => createGuard((o) => new RateLimiterMemory(o));
const ok = async () => "ran";

describe("guarded", () => {
  it("limiter returns SLOW_DOWN on the 21st call in an hour per session", async () => {
    const guarded = memory();
    for (let i = 0; i < LIMITS.extract.session; i++) {
      // different IPs: only the per-session limit can trip
      expect(await guarded("sess-1", `10.0.0.${i}`, "extract", ok)).toEqual({ result: "ran" });
    }
    expect(LIMITS.extract.session).toBe(20);
    expect(await guarded("sess-1", "10.0.1.1", "extract", ok)).toMatchObject({ error: "SLOW_DOWN" });
    // another session is unaffected
    expect(await guarded("sess-2", "10.0.1.1", "extract", ok)).toEqual({ result: "ran" });
  });

  it("limits each IP across sessions (60 an hour for extract)", async () => {
    const guarded = memory();
    for (let i = 0; i < 60; i++) expect(await guarded(`s${i}`, "1.2.3.4", "extract", ok)).toEqual({ result: "ran" });
    expect(await guarded("fresh", "1.2.3.4", "extract", ok)).toMatchObject({ error: "SLOW_DOWN" });
  });

  it("checks the narrow per-session limit before the wide per-IP one", async () => {
    const guarded = memory();
    for (let i = 0; i < 20; i++) await guarded("busy", "5.5.5.5", "extract", ok);
    // 10 refused calls from the exhausted session must not use up the shared IP budget
    for (let i = 0; i < 10; i++) await guarded("busy", "5.5.5.5", "extract", ok);
    for (let i = 0; i < 40; i++) expect(await guarded(`other${i}`, "5.5.5.5", "extract", ok)).toEqual({ result: "ran" });
  });

  it("refunds a refusal before the model call, and only that", async () => {
    const guarded = memory();
    for (let i = 0; i < 50; i++) {
      await guarded("s", "9.9.9.9", "extract", async ({ refund }) => {
        await refund();
        await refund(); // idempotent: one request returns at most its own point
        return "refused";
      });
    }
    // all refunded: the full budget is still there
    for (let i = 0; i < 20; i++) expect(await guarded("s", "9.9.9.9", "extract", ok)).toEqual({ result: "ran" });
    expect(await guarded("s", "9.9.9.9", "extract", ok)).toMatchObject({ error: "SLOW_DOWN" });
  });

  it("does not run the action when refused", async () => {
    const guarded = memory();
    let runs = 0;
    for (let i = 0; i < 25; i++) await guarded("s", "1.1.1.1", "extract", async () => ++runs);
    expect(runs).toBe(20);
  });

  it("seal has its own, smaller budget", async () => {
    const guarded = memory();
    for (let i = 0; i < 10; i++) expect(await guarded("s", "2.2.2.2", "seal", ok)).toEqual({ result: "ran" });
    expect(await guarded("s", "2.2.2.2", "seal", ok)).toMatchObject({ error: "SLOW_DOWN" });
    expect(await guarded("s", "2.2.2.2", "extract", ok)).toEqual({ result: "ran" });
  });

  it("hashes keys before they reach the store", async () => {
    const seen: string[] = [];
    const guarded = createGuard(
      (o) => {
        const l = new RateLimiterMemory(o);
        const consume = l.consume.bind(l);
        l.consume = (key, pts) => {
          seen.push(String(key));
          return consume(key, pts);
        };
        return l;
      },
      { hashKey: (k) => `h(${k.length})` },
    );
    await guarded("sess", "203.0.113.7", "extract", ok);
    expect(seen.join(" ")).not.toContain("203.0.113.7");
  });

  it("keys IPv6 by its /64 prefix, so rotating addresses inside one /64 shares a budget", async () => {
    const guarded = memory();
    for (let i = 0; i < 60; i++) {
      const ip = `2001:db8:abcd:12:${(i + 1).toString(16)}::${(i * 7 + 3).toString(16)}`;
      expect(await guarded(`s${i}`, ip, "extract", ok)).toEqual({ result: "ran" });
    }
    expect(await guarded("fresh", "2001:db8:abcd:12:ffff:ffff:ffff:ffff", "extract", ok)).toMatchObject({ error: "SLOW_DOWN" });
    // another /64 is a different bucket
    expect(await guarded("fresh2", "2001:db8:abcd:13::1", "extract", ok)).toEqual({ result: "ran" });
  });

  it("ipBucket: IPv4 as-is, IPv6 /64 in canonical form, IPv4-mapped IPv6 as IPv4", () => {
    expect(ipBucket("203.0.113.7")).toBe("203.0.113.7");
    expect(ipBucket("2001:DB8:0:1::5")).toBe("2001:db8:0:1::/64");
    expect(ipBucket("2001:db8:0000:0001:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:0:1::/64");
    expect(ipBucket("::1")).toBe("0:0:0:0::/64");
    expect(ipBucket("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(ipBucket("::ffff:198.51.100.4")).toBe("198.51.100.4");
    expect(ipBucket("unknown")).toBe("unknown");
  });

  it("uses one generic message", () => {
    expect(SLOW_DOWN_MESSAGE).toBe("Too many tries, wait a moment");
  });
});

describe("guarded.pre (cheapest check, before the session lookup)", () => {
  it("allows 300 an hour per IP bucket, then refuses; another IP is unaffected", async () => {
    const guarded = memory();
    for (let i = 0; i < 300; i++) expect(await guarded.pre("7.7.7.7")).toEqual({ ok: true });
    expect(await guarded.pre("7.7.7.7")).toMatchObject({ error: "SLOW_DOWN", retryAfter: expect.any(Number) });
    expect(await guarded.pre("7.7.7.8")).toEqual({ ok: true });
  });

  it("buckets IPv6 by its /64", async () => {
    const guarded = memory();
    for (let i = 0; i < 300; i++) await guarded.pre(`2001:db8:1:2:${i}::1`);
    expect(await guarded.pre("2001:db8:1:2:ffff::9")).toMatchObject({ error: "SLOW_DOWN" });
  });
});

describe("SLOW_DOWN carries retryAfter", () => {
  it("seconds until the window resets", async () => {
    const guarded = memory();
    for (let i = 0; i < LIMITS.seal.session; i++) await guarded("rs", `3.3.3.${i}`, "seal", ok);
    const r = await guarded("rs", "3.3.3.99", "seal", ok);
    expect(r).toMatchObject({ error: "SLOW_DOWN" });
    const ra = (r as { retryAfter: number }).retryAfter;
    expect(ra).toBeGreaterThan(0);
    expect(ra).toBeLessThanOrEqual(3600);
  });
});
