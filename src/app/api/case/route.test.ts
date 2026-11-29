import { describe, expect, it, vi } from "vitest";
import { RateLimiterMemory } from "rate-limiter-flexible";
import { createGuard, LIMITS, type Guarded } from "@/server/limits";
import { CASE_MAX_BODY_BYTES, createCaseHandler, type CaseDeps } from "@/server/caseHandler";

const USER = "11111111-1111-4111-8111-111111111111";
const NEW_ID = "22222222-2222-4222-8222-222222222222";

function make(over: Partial<CaseDeps> = {}) {
  const create = vi.fn<CaseDeps["createCase"]>(async () => NEW_ID);
  const log = vi.fn();
  const deps: CaseDeps = {
    getCaseOwnerForSession: async () => ({ userId: USER, ownedCase: async () => null }),
    guarded: createGuard((o) => new RateLimiterMemory(o)),
    createCase: create,
    log,
    ...over,
  };
  return { POST: createCaseHandler(deps), create, log };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/case", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("limits", () => {
  it("case: 10 per session and 30 per IP per hour", () => {
    expect(LIMITS.case).toEqual({ session: 10, ip: 30, duration: 3600 });
  });
});

describe("POST /api/case", () => {
  it("creates a case owned by the caller (never from the body)", async () => {
    const { POST, create } = make();
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: NEW_ID });
    expect(create).toHaveBeenCalledWith(USER, "in");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("401 without a session; nothing is created", async () => {
    const { POST, create } = make({ getCaseOwnerForSession: async () => null });
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it("503 when the session lookup itself fails", async () => {
    const { POST } = make({ getCaseOwnerForSession: async () => { throw new Error("auth down"); } });
    expect((await POST(post({ country: "in" }))).status).toBe(503);
  });

  it("400 for a bad body: unknown country, extra keys (owner, is_demo), not JSON, wrong content type", async () => {
    const { POST, create } = make();
    expect((await POST(post({ country: "us" }))).status).toBe(400);
    expect((await POST(post({ country: "in", is_demo: true }))).status).toBe(400);
    expect((await POST(post({ country: "in", owner: USER }))).status).toBe(400);
    expect((await POST(post("nope"))).status).toBe(400);
    expect((await POST(post({ country: "in" }, { "content-type": "text/plain" }))).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("413 for a body over the cap", async () => {
    const { POST } = make();
    expect((await POST(post({ country: "in", pad: "x".repeat(CASE_MAX_BODY_BYTES) }))).status).toBe(413);
  });

  it("429 with Retry-After after the per-session budget (10), and a generic message", async () => {
    const { POST } = make();
    for (let i = 0; i < 10; i++) expect((await POST(post({ country: "in" }))).status).toBe(200);
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(429);
    const retry = Number(res.headers.get("retry-after"));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(3600);
    expect(await res.json()).toEqual({ error: "Too many tries, wait a moment" });
  });

  it("per IP across sessions: 30 an hour, then 429 with Retry-After", async () => {
    let n = 0;
    const { POST } = make({ getCaseOwnerForSession: async () => ({ userId: `s${n++}`, ownedCase: async () => null }) });
    for (let i = 0; i < 30; i++) expect((await POST(post({ country: "in" }))).status).toBe(200);
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("refunds a refusal before the insert (bad body), so retries do not use the budget", async () => {
    const { POST } = make();
    for (let i = 0; i < 25; i++) expect((await POST(post({ country: "zz" }))).status).toBe(400);
    for (let i = 0; i < 10; i++) expect((await POST(post({ country: "in" }))).status).toBe(200);
  });

  it("does NOT refund once the insert ran, even when it failed (500, generic, nothing logged)", async () => {
    const failing = vi.fn(async () => {
      throw new Error("secret db detail");
    });
    const { POST, log } = make({ createCase: failing });
    for (let i = 0; i < 10; i++) {
      const res = await POST(post({ country: "in" }));
      expect(res.status).toBe(500);
      const text = JSON.stringify(await res.json()) + JSON.stringify(log.mock.calls);
      expect(text).not.toContain("secret db detail");
      expect(text).not.toContain(USER);
    }
    expect((await POST(post({ country: "in" }))).status).toBe(429);
    expect(failing).toHaveBeenCalledTimes(10);
  });

  it("order: pre-auth IP check, then session lookup, then the limiter, then the insert", async () => {
    const calls: string[] = [];
    const inner = createGuard((o) => new RateLimiterMemory(o));
    const guarded = Object.assign(
      (async (...a: Parameters<Guarded>) => {
        calls.push("guarded");
        return inner(...a);
      }) as unknown as Guarded,
      {
        pre: async (ip: string) => {
          calls.push("pre");
          return inner.pre(ip);
        },
      },
    );
    const { POST } = make({
      guarded,
      getCaseOwnerForSession: async () => {
        calls.push("session");
        return { userId: USER, ownedCase: async () => null };
      },
      createCase: async () => {
        calls.push("insert");
        return NEW_ID;
      },
    });
    await POST(post({ country: "in" }));
    expect(calls).toEqual(["pre", "session", "guarded", "insert"]);
  });

  it("an IP over the pre-auth budget gets 429 before any session lookup", async () => {
    const lookup = vi.fn(async () => ({ userId: USER, ownedCase: async () => null }));
    const { POST } = make({ getCaseOwnerForSession: lookup });
    for (let i = 0; i < 300; i++) await POST(post({ country: "in" }));
    lookup.mockClear();
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(429);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("503 (generic) when the limiter store fails", async () => {
    const broken = Object.assign((async () => { throw new Error("db down"); }) as unknown as Guarded, {
      pre: async () => ({ ok: true as const }),
    });
    const { POST } = make({ guarded: broken });
    expect((await POST(post({ country: "in" }))).status).toBe(503);
  });
});
