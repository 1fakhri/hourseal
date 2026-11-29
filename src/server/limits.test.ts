import { describe, expect, it } from "vitest";
import { RateLimiterMemory } from "rate-limiter-flexible";
import { createGuard, LIMITS, SLOW_DOWN_MESSAGE } from "./limits";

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
    expect(await guarded("sess-1", "10.0.1.1", "extract", ok)).toEqual({ error: "SLOW_DOWN" });
    // another session is unaffected
    expect(await guarded("sess-2", "10.0.1.1", "extract", ok)).toEqual({ result: "ran" });
  });

  it("limits each IP across sessions (60 an hour for extract)", async () => {
    const guarded = memory();
    for (let i = 0; i < 60; i++) expect(await guarded(`s${i}`, "1.2.3.4", "extract", ok)).toEqual({ result: "ran" });
    expect(await guarded("fresh", "1.2.3.4", "extract", ok)).toEqual({ error: "SLOW_DOWN" });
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
    expect(await guarded("s", "9.9.9.9", "extract", ok)).toEqual({ error: "SLOW_DOWN" });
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
    expect(await guarded("s", "2.2.2.2", "seal", ok)).toEqual({ error: "SLOW_DOWN" });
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

  it("uses one generic message", () => {
    expect(SLOW_DOWN_MESSAGE).toBe("Too many tries, wait a moment");
  });
});
